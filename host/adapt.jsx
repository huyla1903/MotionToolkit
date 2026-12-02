/*
@title        Adapt (host)
@author       La Gia Huy
@since        2026-11-10
@updated      2026-12-02
@about        Adapt comps: makes 1x1, 4x5, 9x16 or custom sizes of the master comps selected
              in the Project panel. Each size is a duplicate whose layers read their text,
              position and scale live from the master through expressions, one rule per layer:
              nest (full-frame precomps with the master's aspect ratio get their own adapted
              copy), cover (footage fills the frame), fit, pin (offset from the nearest of 9
              frame anchors), rel (relative position) or none. Override in the master layer
              comment with "adapt:<rule> [TL..BR]". A layer with a "Bypass" layer marker is
              left as duplicated (no expressions, no text link). Text is linked to the master and made
              paragraph text that wraps inside the frame (point text rebuilt with its style,
              animators, effects and masks); line-based range selectors are remapped to the
              new line breaks. Ratio-named footage (16x9) is swapped for the matching or
              closest-ratio version. Each adapted layer gets an "Adapt Nudge" control.
              A size with the same ratio as a bigger size (or the master) gets the biggest
              comp of that ratio as a precomp with Adaptive Footage instead.
              9x16 (any size of that ratio): text is scaled to 90% of the master (option),
              wraps to the safe-zone width and is kept inside the safe zone, which is also
              drawn as a locked guide shape layer.
              Ported from AdaptComps_v0.4.0.jsx; replaces Duplicate Comp.
*/

(function (MT) {
    var U = MT.util;
    var A = MT.adapt = {};

    var SCRIPT_NAME = "Adapt";
    var NUDGE_NAME = "Adapt Nudge";
    var COVER_THRESHOLD = 0.95;
    var MAX_DEPTH = 4;
    var CMD_COPY = 19;
    var CMD_PASTE = 20;

    // 9x16 safe zone (from the social template "SM unified template.png", 1080x1920), as
    // fractions of the frame: x 125-829, y 269-1169. The top band (y 269-394) also reaches
    // x 954 (bandR/bandB); a text block can sit anywhere, so text uses the main area only.
    var SAFE_9X16 = { l: 125 / 1080, t: 269 / 1920, r: 830 / 1080, b: 1170 / 1920,
                      bandR: 955 / 1080, bandB: 395 / 1920 };
    var SAFE_GUIDE_NAME = "Safe zone 9x16 (guide)";

    // sizes: [[w, h], ...]. options: { swap, keepBreaks, margin (percent, 0-40),
    // safeZone (9x16 text inside the safe zone + guide layer), textScale916 (percent) }.
    // Masters are the comps selected in the Project panel, or the active comp.
    A.run = function (sizes, options) {
        var masters, list, opts, run, i, w, h, margin, textScale, startComp, msg;

        if (!app.project) {
            return U.fail(U.MSG_NO_PROJECT);
        }
        masters = getMasterComps();
        if (masters.length === 0) {
            return U.fail("Select one or more master comps in the Project panel (or open one in the timeline).");
        }

        list = [];
        for (i = 0; sizes && i < sizes.length; i++) {
            w = parseInt(sizes[i][0], 10);
            h = parseInt(sizes[i][1], 10);
            if (isNaN(w) || isNaN(h) || w < 4 || h < 4 || w > 30000 || h > 30000) {
                return U.fail("Invalid size " + sizes[i][0] + "x" + sizes[i][1] + " (allowed range 4-30000).");
            }
            list[list.length] = [w, h];
        }
        if (list.length === 0) {
            return U.fail("Tick a size or type a custom size (e.g. 1200x628).");
        }

        margin = options && options.margin !== undefined && options.margin !== "" ? Number(options.margin) : 10;
        if (isNaN(margin) || margin < 0 || margin > 40) {
            return U.fail("Text side margin must be a number from 0 to 40.");
        }
        textScale = options && options.textScale916 !== undefined && options.textScale916 !== "" ? Number(options.textScale916) : 90;
        if (isNaN(textScale) || textScale < 10 || textScale > 200) {
            return U.fail("9x16 text scale must be a number from 10 to 200.");
        }
        opts = {
            sizes: list,
            swap: !options || options.swap !== false,
            keepBreaks: !options || options.keepBreaks !== false,
            margin: margin / 100,
            safeZone: !options || options.safeZone !== false,
            textScale916: textScale / 100
        };

        run = { report: [], cache: {}, firstComp: null, created: [] };
        startComp = app.project.activeItem;

        app.beginUndoGroup("Adapt Comps");
        try {
            for (i = 0; i < masters.length; i++) {
                if (countCompsNamed(masters[i].name) > 1) {
                    note(run, "Skipped master \"" + masters[i].name + "\": more than one comp has that name, so expressions cannot find it. Rename it and run again.");
                    continue;
                }
                adaptMaster(masters[i], opts, run);
            }
        } catch (e) {
            note(run, "Error: " + e.toString() + (e.line ? " (line " + e.line + ")" : ""));
        }
        app.endUndoGroup();

        if (run.firstComp) {
            run.firstComp.openInViewer();
        } else if (startComp instanceof CompItem) {
            startComp.openInViewer();
        }

        msg = run.created.length > 0 ?
              "Created " + run.created.length + " comp(s): " + run.created.join(", ") + "." :
              "No comps created.";
        if (run.report.length > 0) {
            return U.warn(msg + " " + run.report.length + " note(s) below.", { lines: run.report, created: run.created });
        }
        return U.ok(msg, { lines: [], created: run.created });
    };

    // ------------------------------------------------------------------ plan

    // Sizes with the same ratio (1% tolerance) as a bigger size, or as the master, are not
    // adapted separately: they get the biggest comp of that ratio as a precomp with Adaptive
    // Footage (e.g. 1000x1500 holds 1080x1620). The biggest of each ratio is adapted first.
    function adaptMaster(master, o, r) {
        var plan = planSizes(master, o.sizes), built = {}, k, p, src, key;

        for (k = 0; k < plan.length; k++) {
            p = plan[k];
            if (!p.from) {
                key = p.w + "x" + p.h;
                built[key] = buildAdapted(master, p.w, p.h, o, r, 0, true) ||
                             findCompNamed(targetName(master.name, master.width, master.height, p.w, p.h));
            }
        }
        for (k = 0; k < plan.length; k++) {
            p = plan[k];
            if (!p.from) {
                continue;
            }
            src = p.from === "master" ? master : built[p.from[0] + "x" + p.from[1]];
            if (src) {
                buildScaled(master, src, p.w, p.h, o, r);
            } else {
                buildAdapted(master, p.w, p.h, o, r, 0, true);
            }
        }
    }

    // Returns [{ w, h, from }]: from is null (adapt), "master", or the [w, h] to precomp.
    function planSizes(master, sizes) {
        var plan = [], k, q, s, t, ratio, best, bestArea, mArea;
        mArea = master.width * master.height;
        for (k = 0; k < sizes.length; k++) {
            s = sizes[k];
            if (s[0] === master.width && s[1] === master.height) {
                continue;
            }
            ratio = s[0] / s[1];
            best = null;
            bestArea = s[0] * s[1];
            if (sameRatio(ratio, master.width / master.height) && mArea > bestArea) {
                best = "master";
                bestArea = mArea;
            }
            for (q = 0; q < sizes.length; q++) {
                t = sizes[q];
                if (q === k || (t[0] === master.width && t[1] === master.height)) {
                    continue;
                }
                if (sameRatio(ratio, t[0] / t[1]) && t[0] * t[1] > bestArea) {
                    best = t;
                    bestArea = t[0] * t[1];
                }
            }
            plan[plan.length] = { w: s[0], h: s[1], from: best };
        }
        return plan;
    }

    function sameRatio(a, b) {
        return Math.abs(a - b) <= b * 0.01;
    }

    // New comp at W x H holding src (a bigger comp of the same ratio) with Adaptive Footage.
    function buildScaled(master, src, W, H, o, r) {
        var name = targetName(master.name, master.width, master.height, W, H), comp, layer;

        if (countCompsNamed(name) > 0) {
            note(r, "Skipped \"" + name + "\": a comp with that name already exists.");
            return null;
        }
        comp = app.project.items.addComp(name, W, H, src.pixelAspect, src.duration, src.frameRate);
        comp.parentFolder = master.parentFolder;
        copyCompSetting(src, comp, "bgColor");
        copyCompSetting(src, comp, "displayStartTime");
        copyCompSetting(src, comp, "workAreaStart");
        copyCompSetting(src, comp, "workAreaDuration");
        copyCompSetting(src, comp, "motionBlur");
        copyCompSetting(src, comp, "shutterAngle");
        copyCompSetting(src, comp, "shutterPhase");
        copyCompSetting(src, comp, "renderer");

        layer = comp.layers.add(src);
        MT.expression.applyAdaptiveFootage(layer);
        layer.comment = "adapt:scaled from " + src.name;
        if (o.safeZone && is916(W, H)) {
            addSafeGuide(comp);
        }

        r.created[r.created.length] = name;
        if (!r.firstComp) {
            r.firstComp = comp;
        }
        return comp;
    }

    function copyCompSetting(src, dst, attr) {
        try {
            dst[attr] = src[attr];
        } catch (e) {
        }
    }

    // ------------------------------------------------------------------ setup

    function note(r, msg) {
        r.report[r.report.length] = msg;
    }

    function getMasterComps() {
        var list = [], sel, k, active;
        sel = app.project.selection;
        for (k = 0; k < sel.length; k++) {
            if (sel[k] instanceof CompItem) {
                list[list.length] = sel[k];
            }
        }
        if (list.length === 0) {
            active = app.project.activeItem;
            if (active instanceof CompItem) {
                list[0] = active;
            }
        }
        return list;
    }

    // ------------------------------------------------------------------ comps

    // Returns the adapted comp (new or reused) or null when skipped.
    function buildAdapted(master, W, H, o, r, depth, isTop) {
        var key, name, comp, ctx, k, layerName;

        key = master.id + "_" + W + "x" + H;
        if (r.cache[key]) {
            return r.cache[key];
        }

        name = targetName(master.name, master.width, master.height, W, H);
        if (countCompsNamed(name) > 0) {
            if (isTop) {
                note(r, "Skipped \"" + name + "\": a comp with that name already exists.");
                return null;
            }
            comp = findCompNamed(name);
            r.cache[key] = comp;
            note(r, "Reused existing precomp \"" + name + "\" (delete it and run again to rebuild it).");
            return comp;
        }

        comp = master.duplicate();
        comp.name = name;
        comp.parentFolder = master.parentFolder;
        comp.width = W;
        comp.height = H;
        r.cache[key] = comp;
        if (isTop) {
            r.created[r.created.length] = comp.name;
            if (!r.firstComp) {
                r.firstComp = comp;
            }
        }

        ctx = {
            master: master,
            comp: comp,
            W: W,
            H: H,
            compRef: "comp(\"" + esc(master.name) + "\")",
            opts: o,
            run: r,
            depth: depth,
            // 9x16 (any size of that ratio): text in the safe zone, scaled to textScale916
            safe: is916(W, H) && o.safeZone ? SAFE_9X16 : null,
            textScale: is916(W, H) ? o.textScale916 : 1
        };

        // A duplicate keeps the layer order, so layer k matches master layer k.
        // Rebuilt text layers take the index of the layer they replace.
        for (k = 1; k <= comp.numLayers; k++) {
            layerName = comp.layer(k).name;
            try {
                adaptLayer(comp.layer(k), master.layer(k), ctx);
            } catch (e) {
                note(r, name + " / " + layerName + ": " + e.toString() + (e.line ? " (line " + e.line + ")" : ""));
            }
        }
        if (isTop && ctx.safe) {
            addSafeGuide(comp);
        }
        return comp;
    }

    function is916(W, H) {
        return Math.abs(W / H - 9 / 16) <= 9 / 16 * 0.01;
    }

    // Adds the 9x16 safe zone as one locked guide shape layer on top (guide layers do not
    // render): a white frame with the safe zone cut out (even-odd fill), drawn in comp
    // coordinates by expressions, so it follows comp size changes.
    function addSafeGuide(comp) {
        var s = SAFE_9X16, layer, group, items, frame, zone, fill, tr;

        layer = comp.layers.addShape();
        layer.name = SAFE_GUIDE_NAME;

        group = layer.property("ADBE Root Vectors Group").addProperty("ADBE Vector Group");
        group.name = "Unsafe area";
        items = group.property("ADBE Vectors Group");

        frame = items.addProperty("ADBE Vector Shape - Rect");
        frame.name = "Frame";
        frame.property("ADBE Vector Rect Size").expression = "[thisComp.width, thisComp.height];";
        frame.property("ADBE Vector Rect Position").expression = "[thisComp.width / 2, thisComp.height / 2];";

        zone = items.addProperty("ADBE Vector Shape - Group");
        zone.name = "Safe zone";
        zone.property("ADBE Vector Shape").expression = [
            "// 9x16 safe zone: main area x " + round4(s.l) + "-" + round4(s.r) + ", y " + round4(s.t) + "-" + round4(s.b) +
                " of the frame; the top band reaches x " + round4(s.bandR) + ".",
            "var W = thisComp.width, H = thisComp.height;",
            "createPath([[W * " + s.l + ", H * " + s.t + "], [W * " + s.bandR + ", H * " + s.t + "], " +
                "[W * " + s.bandR + ", H * " + s.bandB + "], [W * " + s.r + ", H * " + s.bandB + "], " +
                "[W * " + s.r + ", H * " + s.b + "], [W * " + s.l + ", H * " + s.b + "]], [], [], true);"
        ].join("\n");

        fill = items.addProperty("ADBE Vector Graphic - Fill");
        fill.property("ADBE Vector Fill Color").setValue([1, 1, 1]);
        fill.property("ADBE Vector Fill Rule").setValue(2); // even-odd: the safe zone is a hole

        tr = layer.property("ADBE Transform Group");
        tr.property("ADBE Anchor Point").setValue([0, 0]);
        tr.property("ADBE Position").expression = "[0, 0];";
        tr.property("ADBE Opacity").setValue(40);

        layer.guideLayer = true;
        layer.comment = "adapt:guide";
        layer.locked = true;
    }

    function round4(v) {
        return Math.round(v * 10000) / 10000;
    }

    // From Duplicate Comp: renames "AxB" tokens (x, :, or "by" separators) only when they
    // describe the master: its exact resolution (1920x1080) or its aspect ratio (16x9, 16:9).
    // Other numbers in the name are left alone and each token keeps its separator style.
    // Appends the resolution otherwise.
    function targetName(masterName, oldW, oldH, width, height) {
        var name = String(masterName);
        var oldAspect = oldW / oldH;
        var ratio = ratioToken(width, height).split("x");
        var tokenPattern = /([0-9]+)(\s*(?:[xX:]|by|BY|By)\s*)([0-9]+)/g;
        var result = "", lastEnd = 0, found = false, match, start, end, a, b, replacement;

        while ((match = tokenPattern.exec(name)) !== null) {
            start = match.index;
            end = start + match[0].length;
            a = parseInt(match[1], 10);
            b = parseInt(match[3], 10);
            replacement = null;

            if (start > 0 && name.charAt(start - 1) >= "0" && name.charAt(start - 1) <= "9") {
                continue;
            }
            if (a === oldW && b === oldH) {
                replacement = width + match[2] + height;
            } else if (a > 0 && b > 0 && a < 100 && b < 100 &&
                    Math.abs(a / b - oldAspect) / oldAspect < 0.01) {
                replacement = ratio[0] + match[2] + ratio[1];
            }
            if (replacement !== null) {
                result += name.substring(lastEnd, start) + replacement;
                lastEnd = end;
                found = true;
            }
        }

        if (found) {
            return result + name.substring(lastEnd);
        }
        return name.replace(/[\s_\-]+$/, "") + " " + width + "x" + height;
    }

    function countCompsNamed(name) {
        var n = 0, k, it;
        for (k = 1; k <= app.project.numItems; k++) {
            it = app.project.item(k);
            if (it instanceof CompItem && it.name === name) {
                n++;
            }
        }
        return n;
    }

    function findCompNamed(name) {
        var k, it;
        for (k = 1; k <= app.project.numItems; k++) {
            it = app.project.item(k);
            if (it instanceof CompItem && it.name === name) {
                return it;
            }
        }
        return null;
    }

    // ------------------------------------------------------------------ layers

    function adaptLayer(layer, mLayer, ctx) {
        var tag, ref, mode, anchor, swapped, nested, isText, t, pos, sc, label, auto;

        // In AE 2026 TextLayer and ShapeLayer are not "instanceof AVLayer", so test each.
        if (!(layer instanceof AVLayer || layer instanceof TextLayer || layer instanceof ShapeLayer) ||
                layer.guideLayer || !layer.hasVideo) {
            return;
        }
        // A "Bypass" layer marker (in the master): left exactly as duplicated.
        if (U.isBypassed(mLayer)) {
            return;
        }

        ref = layerRef(mLayer, ctx);
        isText = layer instanceof TextLayer;
        tag = parseTag(mLayer.comment);
        t = sampleTime(mLayer, ctx.master);

        if (isText) {
            if (!layer.threeDLayer && !(tag && tag.mode === "none")) {
                layer = ensureBoxText(layer, mLayer, t, ctx);
            }
            linkText(layer, ref, ctx.opts.keepBreaks);
            remapLineSelectors(layer, mLayer, t, ctx);
        }

        if (tag && tag.mode === "none") {
            return;
        }
        if (layer.threeDLayer) {
            note(ctx.run, ctx.comp.name + " / " + layer.name + ": 3D layer left as duplicated.");
            return;
        }
        if (layer.parent) {
            return; // follows its parent
        }

        swapped = null;
        nested = null;
        if (ctx.opts.swap && layer.source instanceof FootageItem) {
            swapped = trySwap(layer, ctx);
        }
        if (!tag && layer.source instanceof CompItem && ctx.depth < MAX_DEPTH &&
                sameAspect(layer.source, ctx.master) && coversFrame(mLayer, ctx.master, t)) {
            nested = nestPrecomp(layer, ctx);
        }

        auto = !tag;
        if (tag) {
            mode = tag.mode;
        } else if (nested || (swapped && swapped.exact)) {
            mode = "fit";
        } else if (swapped) {
            mode = "cover"; // closest ratio: fill the frame, crop the rest
        } else {
            mode = autoMode(mLayer, ctx.master, t);
        }

        anchor = null;
        if (mode === "pin") {
            anchor = tag && tag.anchor ? tag.anchor : zoneOf(mLayer, ctx.master, t);
        }

        // Any effect on a collapsed precomp stops its adjustment layers from reaching the
        // layers below, so those (and adjustment layers) get no Nudge control.
        if (!layer.adjustmentLayer && !(layer.source instanceof CompItem && layer.collapseTransformation)) {
            addNudge(layer);
        }

        pos =layer.property("ADBE Transform Group").property("ADBE Position");
        if (pos.dimensionsSeparated) {
            pos.dimensionsSeparated = false;
        }
        sc = layer.property("ADBE Transform Group").property("ADBE Scale");

        sc.expression = scaleExpression(mode, ref, ctx, isText);
        pos.expression = positionExpression(mode, ref, ctx, anchor, isText);

        if (nested) {
            label = "adapt:nest -> " + nested.name;
        } else {
            label = "adapt:" + mode + (anchor ? " " + anchorName(anchor) : "") + (swapped ? (swapped.exact ? " (swapped)" : " (closest ratio)") : "");
        }
        layer.comment = label + (auto ? " (auto)" : "");

        warnUpscale(layer, ctx, t);
    }

    function nestPrecomp(layer, ctx) {
        var pc = layer.source, sub, tw, th;
        if (countCompsNamed(pc.name) !== 1) {
            note(ctx.run, ctx.comp.name + " / " + layer.name + ": precomp \"" + pc.name + "\" has a duplicate name, so it was fitted instead of adapted.");
            return null;
        }
        tw = Math.round(ctx.W * pc.width / ctx.master.width);
        th = Math.round(ctx.H * pc.height / ctx.master.height);
        sub = buildAdapted(pc, tw, th, ctx.opts, ctx.run, ctx.depth + 1, false);
        if (!sub) {
            return null;
        }
        layer.replaceSource(sub, false);
        return sub;
    }

    function sameAspect(a, b) {
        var ra = a.width / a.height, rb = b.width / b.height;
        return Math.abs(ra - rb) <= rb * 0.01;
    }

    function layerRef(mLayer, ctx) {
        var k, n = 0;
        for (k = 1; k <= ctx.master.numLayers; k++) {
            if (ctx.master.layer(k).name === mLayer.name) {
                n++;
            }
        }
        if (n === 1) {
            return ctx.compRef + ".layer(\"" + esc(mLayer.name) + "\")";
        }
        return ctx.compRef + ".layer(" + mLayer.index + ")";
    }

    function parseTag(comment) {
        var m;
        if (!comment) {
            return null;
        }
        m = /adapt\s*:\s*(cover|fit|pin|rel|none)(?:\s+(tl|tr|bl|br|t|l|c|r|b))?/i.exec(comment);
        if (!m) {
            return null;
        }
        return { mode: m[1].toLowerCase(), anchor: m[2] ? anchorFromName(m[2]) : null };
    }

    function anchorFromName(s) {
        var map = { tl: [0, 0], t: [0.5, 0], tr: [1, 0], l: [0, 0.5], c: [0.5, 0.5], r: [1, 0.5], bl: [0, 1], b: [0.5, 1], br: [1, 1] };
        return map[s.toLowerCase()];
    }

    function anchorName(a) {
        var v = a[1] === 0 ? "T" : (a[1] === 1 ? "B" : "");
        var hz = a[0] === 0 ? "L" : (a[0] === 1 ? "R" : "");
        return (v + hz) || "C";
    }

    function sampleTime(mLayer, master) {
        var tIn = Math.max(mLayer.inPoint, 0);
        var tOut = Math.min(mLayer.outPoint, master.duration);
        if (tOut <= tIn) {
            return tIn;
        }
        return (tIn + tOut) / 2;
    }

    // Approximate bounds in comp space (ignores rotation and parenting).
    function layerBounds(mLayer, t) {
        var r, tr, p, a, s, x0, x1, y0, y1;
        try {
            r = mLayer.sourceRectAtTime(t, false);
        } catch (e) {
            r = null;
        }
        if (!r || r.width <= 0 || r.height <= 0) {
            if (mLayer.source) {
                r = { left: 0, top: 0, width: mLayer.source.width, height: mLayer.source.height };
            } else {
                return null;
            }
        }
        tr = mLayer.property("ADBE Transform Group");
        p = tr.property("ADBE Position").valueAtTime(t, false);
        a = tr.property("ADBE Anchor Point").valueAtTime(t, false);
        s = tr.property("ADBE Scale").valueAtTime(t, false);
        x0 = p[0] + (r.left - a[0]) * s[0] / 100;
        x1 = p[0] + (r.left + r.width - a[0]) * s[0] / 100;
        y0 = p[1] + (r.top - a[1]) * s[1] / 100;
        y1 = p[1] + (r.top + r.height - a[1]) * s[1] / 100;
        return {
            left: Math.min(x0, x1),
            right: Math.max(x0, x1),
            top: Math.min(y0, y1),
            bottom: Math.max(y0, y1)
        };
    }

    function coversFrame(mLayer, master, t) {
        var b = layerBounds(mLayer, t);
        return !!b && (b.right - b.left) >= master.width * COVER_THRESHOLD &&
               (b.bottom - b.top) >= master.height * COVER_THRESHOLD;
    }

    function autoMode(mLayer, master, t) {
        var src;
        if (mLayer instanceof TextLayer || !coversFrame(mLayer, master, t)) {
            return "pin";
        }
        src = mLayer.source;
        if (src instanceof CompItem) {
            return compHasFootage(src, 0) ? "cover" : "fit";
        }
        return "cover";
    }

    function compHasFootage(comp, depth) {
        var k, src;
        for (k = 1; k <= comp.numLayers; k++) {
            src = comp.layer(k).source;
            if (src instanceof FootageItem && src.hasVideo && !(src.mainSource instanceof SolidSource)) {
                return true;
            }
            if (src instanceof CompItem && depth < 3 && compHasFootage(src, depth + 1)) {
                return true;
            }
        }
        return false;
    }

    function zoneOf(mLayer, master, t) {
        var b = layerBounds(mLayer, t), cx, cy;
        if (!b) {
            return [0.5, 0.5];
        }
        cx = (b.left + b.right) / 2 / master.width;
        cy = (b.top + b.bottom) / 2 / master.height;
        return [cx < 1 / 3 ? 0 : (cx > 2 / 3 ? 1 : 0.5), cy < 1 / 3 ? 0 : (cy > 2 / 3 ? 1 : 0.5)];
    }

    // ------------------------------------------------------------------ text

    function textProp(layer) {
        return layer.property("ADBE Text Properties").property("ADBE Text Document");
    }

    // Always points Source Text at the master, so translations flow into every size.
    function linkText(layer, ref, keepBreaks) {
        var st = textProp(layer);
        if (keepBreaks) {
            st.expression = ref + ".text.sourceText";
        } else {
            st.expression = [
                "// " + SCRIPT_NAME + ": master text with line breaks turned into spaces",
                "String(" + ref + ".text.sourceText).replace(/[\\r\\n\\u0003]+/g, \" \");"
            ].join("\n");
        }
    }

    // Range selectors based on Lines count lines, and wrapping changes the lines: a master
    // line can become two. Start/End get an expression that maps their own (keyframed)
    // values from master line positions to this layer's lines, matched by character, so
    // "reveal line 2" still reveals the same words. Baked from the current text: run the
    // script again after the master text changes the line breaks.
    function remapLineSelectors(layer, mLayer, t, ctx) {
        var anims, a, sels, s, sel, adv, units, map = null, names;
        anims = layer.property("ADBE Text Properties").property("ADBE Text Animators");
        if (!anims) {
            return;
        }
        for (a = 1; a <= anims.numProperties; a++) {
            sels = anims.property(a).property("ADBE Text Selectors");
            for (s = 1; sels && s <= sels.numProperties; s++) {
                sel = sels.property(s);
                if (sel.matchName !== "ADBE Text Selector") {
                    continue;
                }
                adv = sel.property("ADBE Text Range Advanced");
                if (adv.property("ADBE Text Range Type2").value !== 4) {
                    continue; // not based on Lines
                }
                if (!map) {
                    map = lineMap(layer, mLayer, t);
                    if (!map) {
                        note(ctx.run, ctx.comp.name + " / " + layer.name + ": could not read the line layout (needs AE 24.x+); line-based range selector left as is.");
                        return;
                    }
                    if (map.identity) {
                        return;
                    }
                }
                units = adv.property("ADBE Text Range Units").value;
                names = units === 2 ?
                        ["ADBE Text Index Start", "ADBE Text Index End", "ADBE Text Index Offset"] :
                        ["ADBE Text Percent Start", "ADBE Text Percent End", "ADBE Text Percent Offset"];
                sel.property(names[0]).expression = lineMapExpression(map, names[2], units !== 2);
                sel.property(names[1]).expression = lineMapExpression(map, names[2], units !== 2);
            }
        }
    }

    function lineRanges(td) {
        var n, k, r, out = [];
        if (typeof td.composedLineCount !== "number") {
            return null;
        }
        n = td.composedLineCount;
        for (k = 0; k < n; k++) {
            r = td.composedLineRange(k);
            out[out.length] = [r.characterStart, r.characterEnd];
        }
        return out.length > 0 ? out : null;
    }

    // Line position (0..lines) of character position c.
    function linePos(ranges, c) {
        var k, a, b;
        for (k = 0; k < ranges.length; k++) {
            a = ranges[k][0];
            b = ranges[k][1];
            if (c < b || k === ranges.length - 1) {
                return k + (b > a ? Math.min(1, Math.max(0, (c - a) / (b - a))) : 0);
            }
        }
        return ranges.length;
    }

    // Breakpoints X (master line positions) -> Y (this layer's line positions).
    function lineMap(layer, mLayer, t) {
        var mR, aR, mt, at, cs, seen, k, X, Y, x, y, same;
        try {
            mt = textProp(mLayer).valueAtTime(t, false);
            at = textProp(layer).valueAtTime(t, false);
            mR = lineRanges(mt);
            aR = lineRanges(at);
        } catch (e) {
            return null;
        }
        if (!mR || !aR) {
            return null;
        }
        same = mR.length === aR.length;
        for (k = 0; same && k < mR.length; k++) {
            same = mR[k][0] === aR[k][0] && mR[k][1] === aR[k][1];
        }
        if (same) {
            return { identity: true };
        }
        cs = [];
        seen = {};
        for (k = 0; k < mR.length; k++) {
            addUnique(cs, seen, mR[k][0]);
            addUnique(cs, seen, mR[k][1]);
        }
        for (k = 0; k < aR.length; k++) {
            addUnique(cs, seen, aR[k][0]);
            addUnique(cs, seen, aR[k][1]);
        }
        cs.sort(function (p, q) { return p - q; });
        X = [];
        Y = [];
        for (k = 0; k < cs.length; k++) {
            x = Math.round(linePos(mR, cs[k]) * 10000) / 10000;
            y = Math.round(linePos(aR, cs[k]) * 10000) / 10000;
            if (X.length === 0 || x > X[X.length - 1]) {
                X[X.length] = x;
                Y[Y.length] = y;
            }
        }
        return { identity: false, X: X, Y: Y, mLines: mR.length, aLines: aR.length };
    }

    function addUnique(list, seen, v) {
        if (!seen[v]) {
            seen[v] = true;
            list[list.length] = v;
        }
    }

    function lineMapExpression(map, offsetName, percent) {
        var lines = [
            "// " + SCRIPT_NAME + ": master line positions (" + map.mLines + " lines) -> this size (" + map.aLines + " lines).",
            "// Edit the keyframes as usual; re-run " + SCRIPT_NAME + " if the line breaks change.",
            "var X = [" + map.X.join(", ") + "];",
            "var Y = [" + map.Y.join(", ") + "];",
            "var o = thisProperty.propertyGroup(1)(\"" + offsetName + "\").value;"
        ];
        if (percent) {
            lines[lines.length] = "var x = (value + o) / 100 * " + map.mLines + ";";
        } else {
            lines[lines.length] = "var x = value + o;";
        }
        lines = lines.concat([
            "var n = X.length, y = x, i;",
            "if (x <= X[0]) { y = Y[0] + (x - X[0]); }",
            "else if (x >= X[n - 1]) { y = Y[n - 1] + (x - X[n - 1]); }",
            "else { for (i = 1; i < n; i++) { if (x <= X[i]) { y = Y[i - 1] + (Y[i] - Y[i - 1]) * (x - X[i - 1]) / (X[i] - X[i - 1]); break; } } }"
        ]);
        if (percent) {
            lines[lines.length] = "y / " + map.aLines + " * 100 - o;";
        } else {
            lines[lines.length] = "y - o;";
        }
        return lines.join("\n");
    }

    // Returns the layer to keep working with: the same layer, or the paragraph-text
    // layer that replaced it.
    // The box is in layer space, so it is divided by the scale the layer will get
    // (master scale x short-side ratio x 9x16 text scale) to fit the text width: the 9x16
    // safe zone, or the frame minus the side margins.
    function ensureBoxText(layer, mLayer, t, ctx) {
        var w, h, td, ms, g, sx, sy;
        g = Math.min(ctx.W, ctx.H) / Math.min(ctx.master.width, ctx.master.height) * ctx.textScale;
        ms = mLayer.property("ADBE Transform Group").property("ADBE Scale").valueAtTime(t, false);
        sx = Math.max(0.01, Math.abs(ms[0]) / 100 * g);
        sy = Math.max(0.01, Math.abs(ms[1]) / 100 * g);
        w = Math.max(10, Math.round(ctx.W * textWidthFraction(ctx) / sx));
        h = Math.max(10, Math.round(ctx.H * 0.9 / sy));
        td = textProp(layer).valueAtTime(layer.inPoint, true);

        if (!td.boxText && !convertWithMenu(layer, ctx.comp)) {
            if (layer.isTrackMatte || layer.hasTrackMatte) {
                note(ctx.run, ctx.comp.name + " / " + layer.name + ": point text kept (track matte); it is scaled down when too wide instead of wrapped.");
                return layer;
            }
            layer = rebuildAsBox(layer, w, h, ctx);
        }
        setBoxSize(layer, w, h, ctx);
        return layer;
    }

    function convertWithMenu(layer, comp) {
        var id = 0;
        try {
            id = app.findMenuCommandId("Convert to Paragraph Text");
        } catch (e) {
            id = 0;
        }
        if (!id) {
            return false;
        }
        try {
            comp.openInViewer();
            selectOnly(comp, layer);
            app.executeCommand(id);
        } catch (e2) {
            return false;
        }
        return textProp(layer).valueAtTime(layer.inPoint, true).boxText === true;
    }

    function setBoxSize(layer, w, h, ctx) {
        var st = textProp(layer), td, k;
        try {
            if (st.numKeys > 0) {
                for (k = 1; k <= st.numKeys; k++) {
                    td = st.keyValue(k);
                    if (td.boxText) {
                        td.boxTextSize = [w, h];
                        st.setValueAtKey(k, td);
                    }
                }
            } else {
                td = st.valueAtTime(layer.inPoint, true);
                if (td.boxText) {
                    td.boxTextSize = [w, h];
                    st.setValue(td);
                }
            }
        } catch (e) {
            note(ctx.run, ctx.comp.name + " / " + layer.name + ": could not set the text box size (" + e.toString() + ").");
        }
    }

    // Replaces a point-text layer with a paragraph-text layer at the same index.
    function rebuildAsBox(old, w, h, ctx) {
        var comp = ctx.comp, src, nl, ntd, tr0, tr1, k, props, missing;

        src = textProp(old).valueAtTime(old.inPoint, true);
        nl = comp.layers.addBoxText([w, h], src.text);
        ntd = textProp(nl).value;
        ntd.text = src.text; // text first: setting it afterwards resets kerning
        copyTextStyle(src, ntd);
        textProp(nl).setValue(ntd);

        nl.moveBefore(old);
        if (old.stretch !== 100) {
            nl.stretch = old.stretch;
        }
        nl.startTime = old.startTime;
        nl.inPoint = old.inPoint;
        nl.outPoint = old.outPoint;
        nl.name = old.name;
        nl.label = old.label;
        nl.comment = old.comment;
        nl.shy = old.shy;
        nl.motionBlur = old.motionBlur;
        nl.blendingMode = old.blendingMode;
        nl.preserveTransparency = old.preserveTransparency;
        nl.quality = old.quality;
        if (old.parent) {
            nl.parent = old.parent;
        }

        tr0 = old.property("ADBE Transform Group");
        tr1 = nl.property("ADBE Transform Group");
        props = ["ADBE Anchor Point", "ADBE Rotate Z", "ADBE Opacity"];
        for (k = 0; k < props.length; k++) {
            copyProp(tr0.property(props[k]), tr1.property(props[k]));
        }
        copyProp(old.property("ADBE Marker"), nl.property("ADBE Marker"));

        missing = pasteGroups(old, nl, comp, [
            ["ADBE Text Properties", "ADBE Text Animators"],
            ["ADBE Effect Parade"],
            ["ADBE Mask Parade"]
        ]);

        // Paste can move the layer to the current time (seen when the script runs from the
        // AE menu), so put the timing back and line the pasted keyframes up with the original.
        if (Math.abs(nl.startTime - old.startTime) > 0.0001) {
            nl.startTime = old.startTime;
        }
        nl.inPoint = old.inPoint;
        nl.outPoint = old.outPoint;
        alignPastedKeys(old, nl, [
            ["ADBE Text Properties", "ADBE Text Animators"],
            ["ADBE Effect Parade"],
            ["ADBE Mask Parade"]
        ]);
        if (Math.abs(nl.inPoint - old.inPoint) > 0.0001 || Math.abs(nl.outPoint - old.outPoint) > 0.0001) {
            note(ctx.run, comp.name + " / " + old.name + ": rebuilt layer timing differs from the master; check its in/out points.");
        }
        if (missing.length > 0) {
            note(ctx.run, comp.name + " / " + old.name + ": rebuilt as paragraph text, but could not copy " + missing.join(", ") + ". Copy them from the master layer by hand.");
        }

        nl.enabled = old.enabled;
        old.remove();
        return nl;
    }

    // Copies every writable character/paragraph attribute this AE version has (read from
    // reflect, so newer ones like fontCapsOption = All Caps are included). Box geometry,
    // text and read-only attributes are skipped; failures are ignored per attribute.
    function copyTextStyle(src, dst) {
        var skip = { text: 1, boxText: 1, pointText: 1, boxTextSize: 1, boxTextPos: 1, boxOverflow: 1,
                     boxAutoFitPolicy: 1, boxFirstBaselineAlignment: 1, boxFirstBaselineAlignmentMinimum: 1,
                     boxInsetSpacing: 1, boxVerticalAlignment: 1, composedLineCount: 1, paragraphCount: 1,
                     baselineLocs: 1, fontObject: 1, fontFamily: 1, fontStyle: 1, fontLocation: 1,
                     allCaps: 1, smallCaps: 1, superscript: 1, subscript: 1, leading: 1,
                     kerning: 1, autoKernType: 1, __proto__: 1 };
        var fallback = ["font", "fontSize", "applyFill", "fillColor", "applyStroke", "strokeColor", "strokeWidth",
                        "strokeOverFill", "tracking", "autoLeading", "justification", "baselineShift",
                        "horizontalScale", "verticalScale", "tsume", "fauxBold", "fauxItalic", "ligature",
                        "kerningType", "direction", "fontCapsOption", "fontBaselineOption"];
        var names = [], props, k, pass;
        try {
            props = src.reflect.properties;
            for (k = 0; k < props.length; k++) {
                if (!skip[props[k].name]) {
                    names[names.length] = props[k].name;
                }
            }
        } catch (e) {
            names = fallback;
        }
        if (names.length === 0) {
            names = fallback;
        }
        // Two passes, so values that need a switch first (applyFill before fillColor,
        // applyStroke before strokeColor, font before fauxBold) still land.
        for (pass = 0; pass < 2; pass++) {
            for (k = 0; k < names.length; k++) {
                try {
                    if (src[names[k]] !== undefined) {
                        dst[names[k]] = src[names[k]];
                    }
                } catch (e2) {
                }
            }
        }
        try {
            if (src.autoLeading) {
                dst.autoLeading = true;
            } else {
                dst.autoLeading = false;
                dst.leading = src.leading;
            }
        } catch (e3) {
        }
        // Manual kerning switches auto kerning off, so the kerning mode goes last.
        try {
            if (src.autoKernType === AutoKernType.NO_AUTO_KERN) {
                dst.kerning = src.kerning;
            }
            dst.autoKernType = src.autoKernType;
        } catch (e4) {
        }
    }

    function copyProp(src, dst) {
        var k, t, n;
        try {
            if (src.numKeys === 0) {
                if (src.propertyValueType !== PropertyValueType.NO_VALUE && src.matchName !== "ADBE Marker") {
                    dst.setValue(src.valueAtTime(0, true));
                }
            } else {
                for (k = 1; k <= src.numKeys; k++) {
                    t = src.keyTime(k);
                    dst.setValueAtTime(t, src.keyValue(k));
                }
                for (k = 1; k <= src.numKeys; k++) {
                    n = dst.nearestKeyIndex(src.keyTime(k));
                    try {
                        dst.setInterpolationTypeAtKey(n, src.keyInInterpolationType(k), src.keyOutInterpolationType(k));
                        dst.setTemporalEaseAtKey(n, src.keyInTemporalEase(k), src.keyOutTemporalEase(k));
                    } catch (e1) {
                    }
                }
            }
            if (src.canSetExpression && src.expression !== "") {
                dst.expression = src.expression;
                dst.expressionEnabled = src.expressionEnabled;
            }
        } catch (e) {
        }
    }

    // Copies property groups (text animators, effects, masks) with Edit > Copy / Paste.
    // Returns the names of groups that did not arrive.
    function pasteGroups(old, nl, comp, paths) {
        var missing = [], k, g, gNew, c, first;
        comp.openInViewer();
        try {
            if (app.activeViewer) {
                app.activeViewer.setActive();
            }
        } catch (eV) {
        }
        for (k = 0; k < paths.length; k++) {
            g = resolve(old, paths[k]);
            if (!g || g.numProperties === 0) {
                continue;
            }
            try {
                first = earliestKey(g, null);
                if (first !== null) {
                    comp.time = first; // pasted keys start at the current time
                }
                selectOnly(comp, null);
                for (c = 1; c <= g.numProperties; c++) {
                    g.property(c).selected = true;
                }
                app.executeCommand(CMD_COPY);
                selectOnly(comp, nl);
                app.executeCommand(CMD_PASTE);
            } catch (e) {
            }
            gNew = resolve(nl, paths[k]);
            if (!gNew || gNew.numProperties < g.numProperties) {
                missing[missing.length] = g.name;
            }
        }
        selectOnly(comp, null);
        return missing;
    }

    // Moves the keyframes of each pasted group so its first key matches the original's.
    function alignPastedKeys(old, nl, paths) {
        var k, g, gNew, e0, e1;
        for (k = 0; k < paths.length; k++) {
            g = resolve(old, paths[k]);
            gNew = resolve(nl, paths[k]);
            if (!g || !gNew) {
                continue;
            }
            e0 = earliestKey(g, null);
            e1 = earliestKey(gNew, null);
            if (e0 !== null && e1 !== null && Math.abs(e1 - e0) > 0.0001) {
                shiftKeys(gNew, e0 - e1);
            }
        }
    }

    function shiftKeys(group, d) {
        var k, p, n, j, keys, idx;
        for (k = 1; k <= group.numProperties; k++) {
            p = group.property(k);
            if (p.propertyType !== PropertyType.PROPERTY) {
                shiftKeys(p, d);
                continue;
            }
            n = p.numKeys;
            if (n === 0) {
                continue;
            }
            keys = [];
            for (j = 1; j <= n; j++) {
                keys[keys.length] = {
                    t: p.keyTime(j),
                    v: p.keyValue(j),
                    iIn: p.keyInInterpolationType(j),
                    iOut: p.keyOutInterpolationType(j),
                    eIn: safeEase(p, j, true),
                    eOut: safeEase(p, j, false)
                };
            }
            for (j = n; j >= 1; j--) {
                p.removeKey(j);
            }
            for (j = 0; j < keys.length; j++) {
                p.setValueAtTime(keys[j].t + d, keys[j].v);
            }
            for (j = 0; j < keys.length; j++) {
                idx = p.nearestKeyIndex(keys[j].t + d);
                try {
                    p.setInterpolationTypeAtKey(idx, keys[j].iIn, keys[j].iOut);
                    if (keys[j].eIn && keys[j].eOut) {
                        p.setTemporalEaseAtKey(idx, keys[j].eIn, keys[j].eOut);
                    }
                } catch (e) {
                }
            }
        }
    }

    function safeEase(p, j, isIn) {
        try {
            return isIn ? p.keyInTemporalEase(j) : p.keyOutTemporalEase(j);
        } catch (e) {
            return null;
        }
    }

    function resolve(layer, path) {
        var p = layer, k;
        for (k = 0; k < path.length && p; k++) {
            p = p.property(path[k]);
        }
        return p;
    }

    function earliestKey(group, best) {
        var k, p;
        for (k = 1; k <= group.numProperties; k++) {
            p = group.property(k);
            if (p.propertyType === PropertyType.PROPERTY) {
                if (p.numKeys > 0 && (best === null || p.keyTime(1) < best)) {
                    best = p.keyTime(1);
                }
            } else {
                best = earliestKey(p, best);
            }
        }
        return best;
    }

    function selectOnly(comp, layer) {
        var k, sp = comp.selectedProperties;
        for (k = sp.length - 1; k >= 0; k--) {
            try {
                sp[k].selected = false;
            } catch (e) {
            }
        }
        for (k = 1; k <= comp.numLayers; k++) {
            comp.layer(k).selected = false;
        }
        if (layer) {
            layer.selected = true;
        }
    }

    // ------------------------------------------------------------------ swap

    // Swaps a ratio-named file (e.g. "... 16x9 ...") for its version made for this size.
    // Exact ratio or size first; otherwise the version that needs the least cropping
    // (the master file counts too). Returns null (no swap) or { exact, item }.
    function trySwap(layer, ctx) {
        var src = layer.source, key, cands = [], seen = {}, k, it, files, f, name, r, best = null, bestCost = 2, cost,
            target, io, item, exact;

        if (!src.file || !hasSizeToken(src.name, ctx.master.width, ctx.master.height)) {
            return null;
        }
        key = normKey(src.name);
        target = ctx.W / ctx.H;

        for (k = 1; k <= app.project.numItems; k++) {
            it = app.project.item(k);
            if (it instanceof FootageItem && it.file && it.width > 0 && it.height > 0 && normKey(it.name) === key) {
                seen[it.file.fsName] = true;
                cands[cands.length] = { item: it, name: it.name, ratio: it.width / it.height,
                                        exact: hasSizeToken(it.name, ctx.W, ctx.H) };
            }
        }
        if (src.file.parent && src.file.parent.exists) {
            files = src.file.parent.getFiles();
            for (k = 0; k < files.length; k++) {
                f = files[k];
                if (!(f instanceof File) || seen[f.fsName]) {
                    continue;
                }
                name = File.decode(f.name);
                r = ratioFromName(name);
                if (r && normKey(name) === key) {
                    cands[cands.length] = { file: f, name: name, ratio: r, exact: hasSizeToken(name, ctx.W, ctx.H) };
                }
            }
        }

        for (k = 0; k < cands.length; k++) {
            cost = cands[k].exact ? -1 : 1 - Math.min(cands[k].ratio, target) / Math.max(cands[k].ratio, target);
            if (cost < bestCost) {
                bestCost = cost;
                best = cands[k];
            }
        }
        if (!best || best.item === src) {
            if (!best || bestCost > 0.005) {
                note(ctx.run, ctx.comp.name + " / " + layer.name + ": no " + ratioToken(ctx.W, ctx.H) +
                     " version of \"" + src.name + "\" and none closer than the master file; kept it (cover).");
            }
            return null;
        }

        item = best.item;
        if (!item) {
            io = new ImportOptions(best.file);
            if (!io.canImportAs(ImportAsType.FOOTAGE)) {
                return null;
            }
            item = app.project.importFile(io);
            item.parentFolder = src.parentFolder;
        }
        exact = best.exact || bestCost <= 0.005;
        if (!exact) {
            note(ctx.run, ctx.comp.name + " / " + layer.name + ": no " + ratioToken(ctx.W, ctx.H) + " version; used the closest, \"" +
                 best.name + "\", filling the frame (" + Math.round(bestCost * 100) + "% cropped).");
        }
        layer.replaceSource(item, false);
        return { exact: exact, item: item };
    }

    // Width/height ratio from the first "AxB" token in a file name (9x16 -> 0.5625).
    function ratioFromName(name) {
        var m = /(^|[^0-9a-z])(\d{1,5})\s*(x|_|:|by)\s*(\d{1,5})(?=[^0-9a-z]|$)/i.exec(name);
        if (!m || parseInt(m[2], 10) === 0 || parseInt(m[4], 10) === 0) {
            return 0;
        }
        return parseInt(m[2], 10) / parseInt(m[4], 10);
    }

    // True when the name holds the ratio (16x9) or the size (1920x1080) of w x h.
    function hasSizeToken(name, w, h) {
        var r = ratioToken(w, h).split("x");
        return tokenRegex(r[0], r[1]).test(name) || tokenRegex(w, h).test(name);
    }

    function tokenRegex(a, b) {
        return new RegExp("(^|[^0-9a-z])" + a + "\\s*(x|_|-|:|by)\\s*" + b + "([^0-9a-z]|$)", "i");
    }

    // Name without extension, size/ratio tokens and resolution words, so the
    // 16x9 and 9x16 versions of one asset get the same key.
    function normKey(name) {
        var s = name.toLowerCase();
        s = s.replace(/\.[a-z0-9]{2,4}$/, "");
        s = s.replace(/(^|[^0-9a-z])\d{1,5}(x|_|:|by)\d{1,5}(?=[^0-9a-z]|$)/g, "$1#");
        s = s.replace(/(^|[^0-9a-z])(4k|8k|uhd|fhd|hd|2k)(?=[^0-9a-z]|$)/g, "$1");
        s = s.replace(/[^0-9a-z#]+/g, " ");
        return s.replace(/^\s+|\s+$/g, "");
    }

    // ------------------------------------------------------------------ expressions

    function addNudge(layer) {
        var fx = layer.property("ADBE Effect Parade"), ctrl;
        if (fx.property(NUDGE_NAME)) {
            return;
        }
        ctrl = fx.addProperty("ADBE Point Control");
        ctrl.name = NUDGE_NAME;
        ctrl.property(1).setValue([0, 0]);
    }

    function exprHeader(ref, ctx) {
        return [
            "// " + SCRIPT_NAME + ": reads the master layer; use the \"" + NUDGE_NAME + "\" effect to reframe this size.",
            "var MC = " + ctx.compRef + ";",
            "var M = " + ref + ";",
            "var W = thisComp.width, H = thisComp.height;",
            "var mr = M.sourceRectAtTime(time, false);",
            "var r = sourceRectAtTime(time, false);"
        ];
    }

    // k = how much bigger this layer is drawn than in the master (cover: Math.max, fit: Math.min).
    function coverFactorLines(fn) {
        return [
            "var k = 1;",
            "if (mr.width > 0 && mr.height > 0 && r.width > 0 && r.height > 0) {",
            "    k = Math." + fn + "(W / r.width, H / r.height) / Math." + fn + "(MC.width / mr.width, MC.height / mr.height);",
            "}"
        ];
    }

    // Share of the comp width text may use: the 9x16 safe zone, or the frame minus margins.
    function textWidthFraction(ctx) {
        return ctx.safe ? ctx.safe.r - ctx.safe.l : 1 - 2 * ctx.opts.margin;
    }

    function scaleExpression(mode, ref, ctx, isText) {
        var lines = exprHeader(ref, ctx);
        lines[lines.length] = "var ms = M.transform.scale;";
        if (mode === "cover" || mode === "fit") {
            lines = lines.concat(coverFactorLines(mode === "cover" ? "max" : "min"));
        } else {
            lines[lines.length] = "var k = Math.min(W, H) / Math.min(MC.width, MC.height);";
            if (isText) {
                if (ctx.textScale !== 1) {
                    lines[lines.length] = "k = k * " + ctx.textScale + "; // 9x16 text scale";
                }
                lines[lines.length] = "// safety: scale down if a word is still wider than the text area";
                lines[lines.length] = "var w = r.width * Math.abs(ms[0] * k) / 100;";
                lines[lines.length] = "var maxW = W * " + textWidthFraction(ctx) + ";";
                lines[lines.length] = "if (w > maxW && w > 0) { k = k * maxW / w; }";
            }
        }
        lines[lines.length] = "[ms[0] * k, ms[1] * k];";
        return lines.join("\n");
    }

    function positionExpression(mode, ref, ctx, anchor, isText) {
        var lines = exprHeader(ref, ctx);
        lines[lines.length] = "var mc = M.toComp([mr.left + mr.width / 2, mr.top + mr.height / 2]);";

        if (mode === "cover" || mode === "fit") {
            lines = lines.concat(coverFactorLines(mode === "cover" ? "max" : "min"));
            lines[lines.length] = "var tx = W / 2 + (mc[0] - MC.width / 2) * k;";
            lines[lines.length] = "var ty = H / 2 + (mc[1] - MC.height / 2) * k;";
        } else if (mode === "rel") {
            lines[lines.length] = "var tx = mc[0] / MC.width * W;";
            lines[lines.length] = "var ty = mc[1] / MC.height * H;";
        } else {
            lines[lines.length] = "var g = Math.min(W, H) / Math.min(MC.width, MC.height);";
            lines[lines.length] = "var tx = " + anchor[0] + " * W + (mc[0] - " + anchor[0] + " * MC.width) * g;";
            lines[lines.length] = "var ty = " + anchor[1] + " * H + (mc[1] - " + anchor[1] + " * MC.height) * g;";
        }

        lines = lines.concat([
            "var n = [0, 0];",
            "try { n = effect(\"" + NUDGE_NAME + "\")(1); } catch (err) {}",
            "tx += n[0];",
            "ty += n[1];",
            "var a = transform.anchorPoint;",
            "var sx = transform.scale[0] / 100, sy = transform.scale[1] / 100;",
            "var px = tx - (r.left + r.width / 2 - a[0]) * sx;",
            "var py = ty - (r.top + r.height / 2 - a[1]) * sy;"
        ]);

        if (mode === "cover") {
            lines = lines.concat([
                "// keep the frame covered",
                "var x1 = -(r.left - a[0]) * sx, x0 = W - (r.left + r.width - a[0]) * sx;",
                "if (x0 <= x1) { px = Math.min(Math.max(px, x0), x1); }",
                "var y1 = -(r.top - a[1]) * sy, y0 = H - (r.top + r.height - a[1]) * sy;",
                "if (y0 <= y1) { py = Math.min(Math.max(py, y0), y1); }"
            ]);
        }
        if (isText && ctx.safe && (mode === "pin" || mode === "rel")) {
            lines = lines.concat([
                "// keep the text inside the 9x16 safe zone (moved only as far as needed)",
                "var SL = W * " + ctx.safe.l + ", ST = H * " + ctx.safe.t + ", SR = W * " + ctx.safe.r + ", SB = H * " + ctx.safe.b + ";",
                "var vl = px + (r.left - a[0]) * sx, vr = px + (r.left + r.width - a[0]) * sx;",
                "var vt = py + (r.top - a[1]) * sy, vb = py + (r.top + r.height - a[1]) * sy;",
                "if (vr - vl > SR - SL) { px += (SL + SR) / 2 - (vl + vr) / 2; } else if (vl < SL) { px += SL - vl; } else if (vr > SR) { px -= vr - SR; }",
                "if (vb - vt > SB - ST) { py += (ST + SB) / 2 - (vt + vb) / 2; } else if (vt < ST) { py += ST - vt; } else if (vb > SB) { py -= vb - SB; }"
            ]);
        }
        lines[lines.length] = "[px, py];";
        return lines.join("\n");
    }

    function warnUpscale(layer, ctx, t) {
        var src = layer.source, s;
        if (!(src instanceof FootageItem) || !src.hasVideo || src.mainSource instanceof SolidSource) {
            return;
        }
        try {
            s = layer.property("ADBE Transform Group").property("ADBE Scale").valueAtTime(t, false);
        } catch (e) {
            return;
        }
        if (Math.abs(s[0]) > 100.5 || Math.abs(s[1]) > 100.5) {
            note(ctx.run, ctx.comp.name + " / " + layer.name + ": upscaled to " +
                Math.round(Math.max(Math.abs(s[0]), Math.abs(s[1]))) + "% (source " + src.width + "x" + src.height + ").");
        }
    }

    // ------------------------------------------------------------------ utils

    function ratioToken(w, h) {
        var a = w, b = h, tmp;
        while (b) {
            tmp = b;
            b = a % b;
            a = tmp;
        }
        return (w / a) + "x" + (h / a);
    }

    function esc(s) {
        return String(s).replace(/\\/g, "\\\\").replace(/"/g, "\\\"");
    }
})($.global.MT);
