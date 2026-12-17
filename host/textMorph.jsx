/*
@title        Text Morph (host)
@author       La Gia Huy
@since        2026-12-07
@updated      2026-12-17
@about        Morphs one text layer into another (e.g. the same word in two fonts).
              Ported from TextMorph_v0.1.2.jsx. The two selected text layers are used in selection
              order (first = start text, second = end text; Reverse swaps them). Runs Create Shapes
              from Text on both, pairs each character's contours (outer with outer, then hole with
              hole, but only when the hole stays in the letter group that becomes its letter),
              makes each pair compatible (direction, first vertex, vertex count, by splitting bezier
              segments so neither outline changes) and keys the start outlines layer's paths from
              the start frame over the given number of frames. Unpaired contours shrink to / grow
              from a point; an unpaired hole does so inside its own letter, following that letter.
              Layer transforms (incl. parents) are taken into account in 2D only.
*/

(function (MT) {
    var U = MT.util;
    var T = MT.textMorph = {};

    var UNDO_NAME = "Text Morph";
    var MATCH_TOL = 0.03;  // arc-length fraction: closer vertices on both outlines are paired
    var SNAP_TOL = 0.01;   // arc-length fraction: snap the end contour's start to an existing vertex
    var SEG_STEPS = 16;    // samples per bezier segment for arc-length tables
    var ALIGN_A = 64;      // samples on the start contour when looking for the best first vertex
    var ALIGN_B = 256;     // candidate start positions on the end contour (multiple of ALIGN_A)

    // options: { startFrame, duration (frames), ease, inPlace, deleteEnd, reverse }
    T.run = function (options) {
        var comp, texts, i, layer, s, d, fd, dispStart, opts, res, tmp, msg;

        options = options || {};
        comp = U.getActiveComp();
        if (!comp) {
            return U.fail("Open a composition and select two text layers (start text, then end text).");
        }

        texts = [];
        for (i = 0; i < comp.selectedLayers.length; i++) {
            layer = comp.selectedLayers[i];
            if (layer instanceof TextLayer) {
                texts.push(layer);
            }
        }
        if (texts.length !== 2) {
            return U.fail("Select exactly two text layers: first the start text, then the end text (" +
                texts.length + " selected).");
        }
        if (options.reverse) {
            tmp = texts[0];
            texts[0] = texts[1];
            texts[1] = tmp;
        }
        if (texts[0].locked || texts[1].locked) {
            return U.fail("Unlock both text layers first.");
        }

        s = parseInt(options.startFrame, 10);
        d = parseInt(options.duration, 10);
        if (isNaN(s)) {
            return U.fail("Start frame must be a whole number.");
        }
        if (isNaN(d) || d < 1) {
            return U.fail("Duration must be a whole number of frames, 1 or more.");
        }

        fd = comp.frameDuration;
        dispStart = 0;
        try { dispStart = comp.displayStartTime; } catch (e) { dispStart = 0; }

        opts = {
            from: texts[0],
            to: texts[1],
            t0: s * fd - dispStart,
            t1: (s + d) * fd - dispStart,
            ease: options.ease === true,
            inPlace: options.inPlace === true,
            deleteEnd: options.deleteEnd !== false
        };
        msg = "\"" + opts.from.name + "\" into \"" + opts.to.name + "\"";

        app.beginUndoGroup(UNDO_NAME);
        try {
            res = morph(comp, opts);
        } finally {
            app.endUndoGroup();
        }

        msg = "Morphed " + msg + ": " + res.paths + " path(s) keyed, frames " + s + "-" + (s + d) + ".";
        if (res.shrink || res.grow) {
            msg += " Without a partner: " + res.shrink + " shrink, " + res.grow + " grow.";
        }
        return U.ok(msg, { layer: res.name });
    };

    // ------------------------------------------------------------------ main

    // Returns { paths, shrink, grow, name }.
    function morph(comp, opts) {
        var t, outA, outB, LA, LB, Q, unitsA, unitsB, convA, convB, u, r, pairs, jobs,
            k, job, a, b, target, local, pairRes, idx, fromName, shrink, grow;

        t = comp.time;
        shrink = 0;
        grow = 0;
        fromName = opts.from.name;

        outA = createOutlines(comp, opts.from);
        outB = createOutlines(comp, opts.to);

        LA = layerMatrix(outA, t);
        LB = layerMatrix(outB, t);
        Q = opts.inPlace ? mIdent() : mMul(mInv(LA), LB); // end layer space -> start layer space

        unitsA = collectUnits(outA, t, mIdent());
        unitsB = collectUnits(outB, t, Q);
        if (!unitsA.length || !unitsB.length) {
            throw new Error("Create Shapes from Text gave no paths. Check that both text layers contain visible text.");
        }

        // Outer contours of both fonts must run the same way (fonts use opposite conventions).
        convA = orientation(unitsA);
        convB = orientation(unitsB);
        if (convA !== convB) {
            for (u = 0; u < unitsB.length; u++) {
                for (r = 0; r < unitsB[u].length; r++) {
                    unitsB[u][r].L = reverseContour(unitsB[u][r].L);
                    unitsB[u][r].area = -unitsB[u][r].area;
                }
            }
        }
        setTypes(unitsA, convA);
        setTypes(unitsB, convA);

        if (unitsA.length !== unitsB.length) {
            unitsA = [flatten(unitsA)];
            unitsB = [flatten(unitsB)];
        }

        jobs = [];
        for (u = 0; u < unitsA.length; u++) {
            pairs = pairUnit(unitsA[u], unitsB[u]);
            for (k = 0; k < pairs.length; k++) {
                a = pairs[k].a;
                b = pairs[k].b;
                if (a && b) {
                    local = transformContour(b.L, mInv(a.M));
                    pairRes = makeCompatible(a.c, local);
                    jobs.push({ rec: a, sa: pairRes[0], sb: pairRes[1] });
                } else if (a) {
                    jobs.push({ rec: a, sa: a.c, sb: collapseTo(a.c, mApply(mInv(a.M), pairs[k].pt)) });
                    shrink++;
                } else {
                    target = pairs[k].target;
                    local = transformContour(b.L, mInv(target.M));
                    jobs.push({ rec: null, chain: target.chain,
                        sa: collapseTo(local, mApply(mInv(target.M), pairs[k].pt)), sb: local });
                    grow++;
                }
            }
        }

        // Key existing paths first (adding paths shifts indices). Each path is looked up again by its
        // index chain: keying one path can invalidate references to the other paths of the layer.
        for (k = 0; k < jobs.length; k++) {
            job = jobs[k];
            if (job.rec) {
                keyPath(outA, job.rec.chain, job.rec.pathIdx, opts, job.sa, job.sb);
            }
        }
        for (k = 0; k < jobs.length; k++) {
            job = jobs[k];
            if (!job.rec) {
                idx = addPathAfterLast(resolveContents(outA, job.chain));
                keyPath(outA, job.chain, idx, opts, job.sa, job.sb);
            }
        }

        if (opts.deleteEnd) {
            outB.remove();
        }
        outA.name = fromName + " Morph";
        for (k = 1; k <= comp.numLayers; k++) {
            comp.layer(k).selected = false;
        }
        outA.selected = true;
        return { paths: jobs.length, shrink: shrink, grow: grow, name: outA.name };
    }

    // ------------------------------------------------------------------ AE helpers

    function createOutlines(comp, textLayer) {
        var cmd, k, sel, above;
        cmd = 0;
        try { cmd = app.findMenuCommandId("Create Shapes from Text"); } catch (e) { cmd = 0; }
        if (!cmd) {
            cmd = 3781;
        }
        for (k = 1; k <= comp.numLayers; k++) {
            comp.layer(k).selected = false;
        }
        textLayer.selected = true;
        try { comp.openInViewer(); } catch (e2) {}
        app.executeCommand(cmd);

        sel = comp.selectedLayers;
        for (k = 0; k < sel.length; k++) {
            if (sel[k].matchName === "ADBE Vector Layer") {
                return sel[k];
            }
        }
        if (textLayer.index > 1) {
            above = comp.layer(textLayer.index - 1);
            if (above.matchName === "ADBE Vector Layer") {
                return above;
            }
        }
        throw new Error("Create Shapes from Text failed for \"" + textLayer.name + "\". Click in the comp's timeline and try again.");
    }

    function layerMatrix(layer, t) {
        var tr, pos, posProp, m;
        tr = layer.property("ADBE Transform Group");
        posProp = tr.property("ADBE Position");
        if (posProp.dimensionsSeparated) {
            pos = [tr.property("ADBE Position_0").valueAtTime(t, false), tr.property("ADBE Position_1").valueAtTime(t, false)];
        } else {
            pos = posProp.valueAtTime(t, false);
        }
        m = mTRS(tr.property("ADBE Anchor Point").valueAtTime(t, false), pos,
            tr.property("ADBE Scale").valueAtTime(t, false), tr.property("ADBE Rotate Z").valueAtTime(t, false));
        if (layer.parent) {
            m = mMul(layerMatrix(layer.parent, t), m);
        }
        return m;
    }

    function groupMatrix(g, t) {
        var tr = g.property("ADBE Vector Transform Group");
        return mTRS(tr.property("ADBE Vector Anchor").valueAtTime(t, false),
            tr.property("ADBE Vector Position").valueAtTime(t, false),
            tr.property("ADBE Vector Scale").valueAtTime(t, false),
            tr.property("ADBE Vector Rotation").valueAtTime(t, false));
    }

    // One unit per top-level item of the layer contents (a character group from Create Shapes from Text).
    // toSpace maps the layer's space into the start layer's space.
    function collectUnits(layer, t, toSpace) {
        var root, units, k, p, recs;
        root = layer.property("ADBE Root Vectors Group");
        units = [];
        for (k = 1; k <= root.numProperties; k++) {
            p = root.property(k);
            recs = [];
            if (p.matchName === "ADBE Vector Group") {
                walkGroup(p.property("ADBE Vectors Group"), groupMatrix(p, t), [k], recs, t, toSpace);
            } else if (p.matchName === "ADBE Vector Shape - Group") {
                addRec(p, mIdent(), [], recs, t, toSpace);
            }
            if (recs.length) {
                units.push(recs);
            }
        }
        return units;
    }

    function walkGroup(contents, M, chain, recs, t, toSpace) {
        var k, p;
        for (k = 1; k <= contents.numProperties; k++) {
            p = contents.property(k);
            if (p.matchName === "ADBE Vector Group") {
                walkGroup(p.property("ADBE Vectors Group"), mMul(M, groupMatrix(p, t)), chain.concat([k]), recs, t, toSpace);
            } else if (p.matchName === "ADBE Vector Shape - Group") {
                addRec(p, M, chain, recs, t, toSpace);
            }
        }
    }

    function addRec(pathGroup, M, chain, recs, t, toSpace) {
        var shape, c, rec, info;
        shape = pathGroup.property("ADBE Vector Shape").valueAtTime(t, false);
        c = shapeToContour(shape);
        if (c.v.length < 2) {
            return;
        }
        rec = { chain: chain, key: chain.join("/"), pathIdx: pathGroup.propertyIndex, M: M, c: c };
        rec.L = transformContour(c, mMul(toSpace, M));
        info = contourInfo(rec.L);
        rec.area = info.area;
        rec.bb = info.bb;
        recs.push(rec);
    }

    function resolveContents(layer, chain) {
        var contents = layer.property("ADBE Root Vectors Group"), k;
        for (k = 0; k < chain.length; k++) {
            contents = contents.property(chain[k]).property("ADBE Vectors Group");
        }
        return contents;
    }

    // Adds a path right after the last path of a contents group (so the group's fill/stroke/merge apply).
    // Returns the new path group's index in contents.
    function addPathAfterLast(contents) {
        var k, last, p, idx;
        last = 0;
        for (k = 1; k <= contents.numProperties; k++) {
            if (contents.property(k).matchName === "ADBE Vector Shape - Group") {
                last = k;
            }
        }
        p = contents.addProperty("ADBE Vector Shape - Group");
        idx = p.propertyIndex;
        if (last > 0 && idx !== last + 1) {
            p.moveTo(last + 1);
            idx = last + 1;
        }
        return idx;
    }

    // Keys a path. The path is looked up again by index before every call, so no stale
    // property reference is used after the layer's contents change.
    function keyPath(layer, chain, pathIdx, opts, sa, sb) {
        var e, k;
        function get() {
            return resolveContents(layer, chain).property(pathIdx).property("ADBE Vector Shape");
        }
        while (get().numKeys > 0) {
            get().removeKey(1);
        }
        get().setValueAtTime(opts.t0, toShape(sa));
        get().setValueAtTime(opts.t1, toShape(sb));
        if (opts.ease) {
            e = new KeyframeEase(0, 33.33);
            k = get().nearestKeyIndex(opts.t0);
            get().setTemporalEaseAtKey(k, [e], [e]);
            k = get().nearestKeyIndex(opts.t1);
            get().setTemporalEaseAtKey(k, [e], [e]);
        }
    }

    function shapeToContour(s) {
        var c = { v: [], i: [], o: [], closed: s.closed }, k;
        for (k = 0; k < s.vertices.length; k++) {
            c.v.push([s.vertices[k][0], s.vertices[k][1]]);
            c.i.push([s.inTangents[k][0], s.inTangents[k][1]]);
            c.o.push([s.outTangents[k][0], s.outTangents[k][1]]);
        }
        return c;
    }

    function toShape(c) {
        var s = new Shape();
        s.vertices = c.v;
        s.inTangents = c.i;
        s.outTangents = c.o;
        s.closed = c.closed;
        return s;
    }

    // ------------------------------------------------------------------ pairing

    function orientation(units) {
        var sum = 0, u, r, best;
        for (u = 0; u < units.length; u++) {
            best = units[u][0];
            for (r = 1; r < units[u].length; r++) {
                if (Math.abs(units[u][r].area) > Math.abs(best.area)) {
                    best = units[u][r];
                }
            }
            sum += best.area >= 0 ? 1 : -1;
        }
        return sum >= 0 ? 1 : -1;
    }

    function setTypes(units, conv) {
        var u, r;
        for (u = 0; u < units.length; u++) {
            for (r = 0; r < units[u].length; r++) {
                units[u][r].type = units[u][r].area * conv >= 0 ? 1 : -1; // 1 = outer, -1 = hole
            }
        }
    }

    function flatten(units) {
        var out = [], u, r;
        for (u = 0; u < units.length; u++) {
            for (r = 0; r < units[u].length; r++) {
                out.push(units[u][r]);
            }
        }
        return out;
    }

    function unionBox(recs) {
        var bb = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity }, r;
        for (r = 0; r < recs.length; r++) {
            bb.x0 = Math.min(bb.x0, recs[r].bb.x0);
            bb.y0 = Math.min(bb.y0, recs[r].bb.y0);
            bb.x1 = Math.max(bb.x1, recs[r].bb.x1);
            bb.y1 = Math.max(bb.y1, recs[r].bb.y1);
        }
        return bb;
    }

    // Position and size of each contour relative to its unit's bounding box.
    function normInfo(recs) {
        var bb = unionBox(recs), w, h, diag, r, rec, out = [];
        w = Math.max(bb.x1 - bb.x0, 1e-6);
        h = Math.max(bb.y1 - bb.y0, 1e-6);
        diag = Math.sqrt(w * w + h * h);
        for (r = 0; r < recs.length; r++) {
            rec = recs[r];
            out.push({
                x: ((rec.bb.x0 + rec.bb.x1) / 2 - bb.x0) / w,
                y: ((rec.bb.y0 + rec.bb.y1) / 2 - bb.y0) / h,
                s: Math.sqrt(Math.abs(rec.area)) / diag
            });
        }
        return out;
    }

    // Greedy pairing by normalized position + size. Outer contours are paired first. A hole only cuts the
    // outers of its own shape group (each character group has its own fill), so a hole of A pairs with a
    // hole of B only when the outer around the B hole is paired with an outer in the A hole's group.
    // Other holes shrink / grow inside their own letter instead of moving to another one.
    // Returns [{ a, b }] for pairs, [{ a, pt }] for shrinks (pt: end point in start-layer space) and
    // [{ b, target, pt }] for grows (target: the A record whose group gets the new path; pt: start point).
    function pairUnit(ua, ub) {
        var na = normInfo(ua), nb = normInfo(ub), usedA = [], usedB = [], pairs = [], i, j,
            ownA = [], ownB = [], partA = [], partB = [], growT = [], o, cand;

        for (i = 0; i < ua.length; i++) { ownA.push(ua[i].type < 0 ? ownerOf(ua, i) : -1); }
        for (j = 0; j < ub.length; j++) { ownB.push(ub[j].type < 0 ? ownerOf(ub, j) : -1); }

        cand = candidates(ua, ub, na, nb, function (ci, cj) {
            return ua[ci].type > 0 && ub[cj].type > 0;
        });
        takeGreedy(cand, usedA, usedB, partA, partB, pairs, ua, ub);

        cand = candidates(ua, ub, na, nb, function (ci, cj) {
            var ob;
            if (ua[ci].type > 0 || ub[cj].type > 0) {
                return false;
            }
            ob = ownB[cj];
            return ob >= 0 && partB[ob] !== undefined && ua[partB[ob]].key === ua[ci].key;
        });
        takeGreedy(cand, usedA, usedB, partA, partB, pairs, ua, ub);

        for (i = 0; i < ua.length; i++) {
            if (usedA[i]) {
                continue;
            }
            o = ownA[i];
            if (ua[i].type > 0 || o < 0) {
                pairs.push({ a: ua[i], b: null, pt: bbCenter(ua[i].bb) });
            } else if (partA[o] !== undefined) { // its letter morphs: shrink to the matching spot in the new letter
                pairs.push({ a: ua[i], b: null, pt: mapPoint(bbCenter(ua[i].bb), ua[o].bb, ub[partA[o]].bb) });
            } else { // its letter shrinks: shrink to the same point
                pairs.push({ a: ua[i], b: null, pt: bbCenter(ua[o].bb) });
            }
        }
        // Outers first, so a hole can use the group its growing outer was given.
        for (j = 0; j < ub.length; j++) {
            if (!usedB[j] && ub[j].type > 0) {
                growT[j] = nearestRec(ua, ub[j]);
                pairs.push({ a: null, b: ub[j], target: growT[j], pt: bbCenter(ub[j].bb) });
            }
        }
        for (j = 0; j < ub.length; j++) {
            if (usedB[j] || ub[j].type > 0) {
                continue;
            }
            o = ownB[j];
            if (o >= 0 && partB[o] !== undefined) { // grow inside the letter that becomes its letter
                pairs.push({ a: null, b: ub[j], target: ua[partB[o]],
                    pt: mapPoint(bbCenter(ub[j].bb), ub[o].bb, ua[partB[o]].bb) });
            } else if (o >= 0) { // its letter grows too: same group, same point
                pairs.push({ a: null, b: ub[j], target: growT[o], pt: bbCenter(ub[o].bb) });
            } else {
                pairs.push({ a: null, b: ub[j], target: nearestRec(ua, ub[j]), pt: bbCenter(ub[j].bb) });
            }
        }
        return pairs;
    }

    function candidates(ua, ub, na, nb, allowed) {
        var cand = [], i, j, dx, dy, ds;
        for (i = 0; i < ua.length; i++) {
            for (j = 0; j < ub.length; j++) {
                if (!allowed(i, j)) {
                    continue;
                }
                dx = na[i].x - nb[j].x;
                dy = na[i].y - nb[j].y;
                ds = na[i].s - nb[j].s;
                cand.push({ i: i, j: j, cost: dx * dx + dy * dy + ds * ds });
            }
        }
        cand.sort(function (p, q) { return p.cost - q.cost; });
        return cand;
    }

    function takeGreedy(cand, usedA, usedB, partA, partB, pairs, ua, ub) {
        var c, i, j;
        for (c = 0; c < cand.length; c++) {
            i = cand[c].i;
            j = cand[c].j;
            if (!usedA[i] && !usedB[j]) {
                usedA[i] = true;
                usedB[j] = true;
                partA[i] = j;
                partB[j] = i;
                pairs.push({ a: ua[i], b: ub[j] });
            }
        }
    }

    // Index of the outer contour a hole sits in: the smallest outer of the same shape group whose box
    // contains the hole's centre, else the nearest outer of that group, else -1.
    function ownerOf(recs, h) {
        var hc = bbCenter(recs[h].bb), best = -1, bestA = Infinity, near = -1, nearD = Infinity, r, bb, a, dx, dy, d;
        for (r = 0; r < recs.length; r++) {
            if (recs[r].type < 0 || recs[r].key !== recs[h].key) {
                continue;
            }
            bb = recs[r].bb;
            a = Math.abs(recs[r].area);
            if (hc[0] >= bb.x0 && hc[0] <= bb.x1 && hc[1] >= bb.y0 && hc[1] <= bb.y1 && a < bestA) {
                bestA = a;
                best = r;
            }
            dx = bbCenter(bb)[0] - hc[0];
            dy = bbCenter(bb)[1] - hc[1];
            d = dx * dx + dy * dy;
            if (d < nearD) {
                nearD = d;
                near = r;
            }
        }
        return best >= 0 ? best : near;
    }

    function bbCenter(bb) {
        return [(bb.x0 + bb.x1) / 2, (bb.y0 + bb.y1) / 2];
    }

    // The point at the same relative position in box "to" as p has in box "from".
    function mapPoint(p, from, to) {
        var w = from.x1 - from.x0, h = from.y1 - from.y0, u, v;
        u = w > 1e-6 ? (p[0] - from.x0) / w : 0.5;
        v = h > 1e-6 ? (p[1] - from.y0) / h : 0.5;
        return [to.x0 + u * (to.x1 - to.x0), to.y0 + v * (to.y1 - to.y0)];
    }

    function nearestRec(recs, b) {
        var bx = (b.bb.x0 + b.bb.x1) / 2, by = (b.bb.y0 + b.bb.y1) / 2, best = recs[0], bestD = Infinity, r, dx, dy, d;
        for (r = 0; r < recs.length; r++) {
            dx = (recs[r].bb.x0 + recs[r].bb.x1) / 2 - bx;
            dy = (recs[r].bb.y0 + recs[r].bb.y1) / 2 - by;
            d = dx * dx + dy * dy;
            if (d < bestD) {
                bestD = d;
                best = recs[r];
            }
        }
        return best;
    }

    // ------------------------------------------------------------------ contour compatibility

    // Returns [a2, b2]: same vertex count, b2's first vertex aligned to a's first vertex,
    // corresponding vertices at the same relative arc length. Both shapes are unchanged visually.
    function makeCompatible(a, b) {
        if (a.closed && b.closed) {
            b = alignStart(a, b);
        }
        return equalizeVertices(a, b);
    }

    function alignStart(a, b) {
        var ma = measure(a), mb = measure(b), pa, pb, step, o, k, cost, best, bestCost, q, dx, dy, s, idx, d, bestD, seg;
        if (ma.total <= 0 || mb.total <= 0) {
            return b;
        }
        pa = normalizePts(sampleUniform(ma, ALIGN_A));
        pb = normalizePts(sampleUniform(mb, ALIGN_B));
        step = ALIGN_B / ALIGN_A;
        best = 0;
        bestCost = Infinity;
        for (o = 0; o < ALIGN_B; o++) {
            cost = 0;
            for (k = 0; k < ALIGN_A; k++) {
                q = pb[(o + k * step) % ALIGN_B];
                dx = pa[k][0] - q[0];
                dy = pa[k][1] - q[1];
                cost += dx * dx + dy * dy;
                if (cost >= bestCost) {
                    break;
                }
            }
            if (cost < bestCost) {
                bestCost = cost;
                best = o;
            }
        }
        s = best / ALIGN_B * mb.total;

        // Snap to an existing vertex when one is close enough, otherwise add one there.
        idx = -1;
        bestD = SNAP_TOL * mb.total;
        for (k = 0; k < b.v.length; k++) {
            d = Math.abs(mb.starts[k] - s);
            d = Math.min(d, mb.total - d);
            if (d <= bestD) {
                bestD = d;
                idx = k;
            }
        }
        if (idx < 0) {
            seg = segIndexAt(mb, s);
            b = insertAtArcs(b, mb, [s / mb.total]);
            idx = seg + 1;
        }
        return rotateContour(b, idx);
    }

    function equalizeVertices(a, b) {
        var ma = measure(a), mb = measure(b), nA = a.v.length, nB = b.v.length, ta, tb, items, k, matches,
            endA, endB, insA, insB, m, a0i, b0i, a1i, b1i, a0, a1, b0, b1, run, ai, bi, f, a2, b2;

        ta = arcFractions(ma, nA);
        tb = arcFractions(mb, nB);
        endA = a.closed ? nA : nA - 1; // index of the final anchor (closed: virtual vertex at t = 1)
        endB = b.closed ? nB : nB - 1;

        // Pass 1: vertices that sit at about the same place on both outlines become anchors.
        items = [];
        for (k = 1; k < endA; k++) { items.push({ t: ta[k], side: 0, k: k }); }
        for (k = 1; k < endB; k++) { items.push({ t: tb[k], side: 1, k: k }); }
        items.sort(function (p, q) { return p.t - q.t; });
        matches = [[0, 0]];
        k = 0;
        while (k < items.length) {
            if (k + 1 < items.length && items[k].side !== items[k + 1].side && items[k + 1].t - items[k].t <= MATCH_TOL) {
                if (items[k].side === 0) {
                    matches.push([items[k].k, items[k + 1].k]);
                } else {
                    matches.push([items[k + 1].k, items[k].k]);
                }
                k += 2;
            } else {
                k++;
            }
        }
        matches.push([endA, endB]);

        // Pass 2: between anchors, every vertex of one outline gets a new vertex on the other,
        // spaced proportionally so the vertex order stays the same on both.
        insA = [];
        insB = [];
        for (m = 0; m < matches.length - 1; m++) {
            a0i = matches[m][0]; b0i = matches[m][1];
            a1i = matches[m + 1][0]; b1i = matches[m + 1][1];
            a0 = ta[a0i]; a1 = ta[a1i];
            b0 = tb[b0i]; b1 = tb[b1i];
            run = [];
            for (ai = a0i + 1; ai < a1i; ai++) {
                run.push({ f: a1 > a0 ? (ta[ai] - a0) / (a1 - a0) : 0, side: 0 });
            }
            for (bi = b0i + 1; bi < b1i; bi++) {
                run.push({ f: b1 > b0 ? (tb[bi] - b0) / (b1 - b0) : 0, side: 1 });
            }
            run.sort(function (p, q) { return p.f - q.f; });
            for (k = 0; k < run.length; k++) {
                f = run[k].f;
                if (run[k].side === 0) {
                    insB.push(b0 + f * (b1 - b0));
                } else {
                    insA.push(a0 + f * (a1 - a0));
                }
            }
        }

        a2 = insertAtArcs(a, ma, insA);
        b2 = insertAtArcs(b, mb, insB);
        if (a2.v.length !== b2.v.length) {
            throw new Error("Internal error: vertex counts differ (" + a2.v.length + " / " + b2.v.length + ").");
        }
        return [a2, b2];
    }

    // Arc-length fraction of each vertex, plus 1 at index n (end of a closed path).
    function arcFractions(m, n) {
        var out = [], k;
        for (k = 0; k < n; k++) {
            out.push(m.total > 0 ? m.starts[k] / m.total : 0);
        }
        out.push(1);
        if (m.starts.length === n) { // open path: last vertex is the end
            out[n - 1] = 1;
        }
        return out;
    }

    // Splits bezier segments at the given arc-length fractions (exact; the outline does not change).
    function insertAtArcs(c, m, fracs) {
        var n = c.v.length, segCount = m.segs.length, buckets = [], k, j, s, out, pendingIn, P, prevU, us, lu, parts, last;
        for (k = 0; k < segCount; k++) {
            buckets.push([]);
        }
        for (j = 0; j < fracs.length; j++) {
            s = Math.max(0, Math.min(m.total, fracs[j] * m.total));
            k = segIndexAt(m, s);
            buckets[k].push(uAtLen(m.segs[k], s - m.starts[k]));
        }
        out = { v: [], i: [], o: [], closed: c.closed };
        pendingIn = null;
        for (k = 0; k < n; k++) {
            out.v.push([c.v[k][0], c.v[k][1]]);
            out.i.push(pendingIn ? pendingIn : [c.i[k][0], c.i[k][1]]);
            out.o.push([c.o[k][0], c.o[k][1]]);
            pendingIn = null;
            if (k < segCount && buckets[k].length) {
                us = buckets[k];
                us.sort(function (p, q) { return p - q; });
                P = m.segs[k].P;
                prevU = 0;
                for (j = 0; j < us.length; j++) {
                    lu = 1 - prevU > 1e-9 ? (us[j] - prevU) / (1 - prevU) : 0;
                    lu = Math.max(0, Math.min(1, lu));
                    parts = splitBez(P, lu);
                    last = out.v.length - 1;
                    out.o[last] = sub(parts[0][1], parts[0][0]);
                    out.v.push(parts[0][3]);
                    out.i.push(sub(parts[0][2], parts[0][3]));
                    out.o.push([0, 0]);
                    P = parts[1];
                    prevU = us[j];
                }
                last = out.v.length - 1;
                out.o[last] = sub(P[1], P[0]);
                pendingIn = sub(P[2], P[3]);
                if (k === n - 1) { // closing segment ends at vertex 0
                    out.i[0] = pendingIn;
                    pendingIn = null;
                }
            }
        }
        return out;
    }

    function rotateContour(c, idx) {
        var n = c.v.length, out = { v: [], i: [], o: [], closed: c.closed }, k, j;
        for (k = 0; k < n; k++) {
            j = (k + idx) % n;
            out.v.push(c.v[j]);
            out.i.push(c.i[j]);
            out.o.push(c.o[j]);
        }
        return out;
    }

    // Reverses direction, keeping vertex 0 first on closed paths.
    function reverseContour(c) {
        var n = c.v.length, out = { v: [], i: [], o: [], closed: c.closed }, k, j;
        for (k = 0; k < n; k++) {
            j = c.closed ? (n - k) % n : n - 1 - k;
            out.v.push(c.v[j]);
            out.i.push(c.o[j]);
            out.o.push(c.i[j]);
        }
        return out;
    }

    // All vertices at point p (a contour with no partner shrinks to / grows from here).
    function collapseTo(c, p) {
        var out = { v: [], i: [], o: [], closed: c.closed }, k;
        for (k = 0; k < c.v.length; k++) {
            out.v.push([p[0], p[1]]);
            out.i.push([0, 0]);
            out.o.push([0, 0]);
        }
        return out;
    }

    function transformContour(c, m) {
        var out = { v: [], i: [], o: [], closed: c.closed }, k;
        for (k = 0; k < c.v.length; k++) {
            out.v.push(mApply(m, c.v[k]));
            out.i.push(mApplyVec(m, c.i[k]));
            out.o.push(mApplyVec(m, c.o[k]));
        }
        return out;
    }

    function contourInfo(c) {
        var pts = [], n = c.v.length, segCount = c.closed ? n : n - 1, k, j, P, area = 0, bb, p, q;
        for (k = 0; k < segCount; k++) {
            P = segPts(c, k);
            for (j = 0; j < 8; j++) {
                pts.push(bezPt(P, j / 8));
            }
        }
        if (!segCount) {
            pts.push(c.v[0]);
        }
        bb = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
        for (k = 0; k < pts.length; k++) {
            p = pts[k];
            q = pts[(k + 1) % pts.length];
            area += p[0] * q[1] - q[0] * p[1];
            bb.x0 = Math.min(bb.x0, p[0]);
            bb.y0 = Math.min(bb.y0, p[1]);
            bb.x1 = Math.max(bb.x1, p[0]);
            bb.y1 = Math.max(bb.y1, p[1]);
        }
        return { area: area / 2, bb: bb };
    }

    // ------------------------------------------------------------------ arc length

    function measure(c) {
        var n = c.v.length, segCount = c.closed ? n : n - 1, segs = [], starts = [0], total = 0, k, P, tab;
        for (k = 0; k < segCount; k++) {
            P = segPts(c, k);
            tab = lenTable(P);
            segs.push({ P: P, tab: tab, len: tab[tab.length - 1] });
            total += tab[tab.length - 1];
            starts.push(total);
        }
        return { segs: segs, starts: starts, total: total };
    }

    function lenTable(P) {
        var tab = [0], prev = P[0], j, p, dx, dy, acc = 0;
        for (j = 1; j <= SEG_STEPS; j++) {
            p = bezPt(P, j / SEG_STEPS);
            dx = p[0] - prev[0];
            dy = p[1] - prev[1];
            acc += Math.sqrt(dx * dx + dy * dy);
            tab.push(acc);
            prev = p;
        }
        return tab;
    }

    function uAtLen(seg, s) {
        var tab = seg.tab, j, span;
        if (seg.len <= 0 || s <= 0) {
            return 0;
        }
        if (s >= seg.len) {
            return 1;
        }
        for (j = 0; j < SEG_STEPS; j++) {
            if (s <= tab[j + 1]) {
                span = tab[j + 1] - tab[j];
                return (j + (span > 0 ? (s - tab[j]) / span : 0)) / SEG_STEPS;
            }
        }
        return 1;
    }

    function segIndexAt(m, s) {
        var k;
        for (k = 0; k < m.segs.length; k++) {
            if (s < m.starts[k + 1]) {
                return k;
            }
        }
        return m.segs.length - 1;
    }

    function sampleUniform(m, count) {
        var pts = [], j, s, k;
        for (j = 0; j < count; j++) {
            s = m.total * j / count;
            k = segIndexAt(m, s);
            pts.push(bezPt(m.segs[k].P, uAtLen(m.segs[k], s - m.starts[k])));
        }
        return pts;
    }

    // Removes position and scale so only the shape is compared.
    function normalizePts(pts) {
        var mx = 0, my = 0, r = 0, k, dx, dy, out = [];
        for (k = 0; k < pts.length; k++) {
            mx += pts[k][0];
            my += pts[k][1];
        }
        mx /= pts.length;
        my /= pts.length;
        for (k = 0; k < pts.length; k++) {
            dx = pts[k][0] - mx;
            dy = pts[k][1] - my;
            r += dx * dx + dy * dy;
        }
        r = Math.sqrt(r / pts.length) || 1;
        for (k = 0; k < pts.length; k++) {
            out.push([(pts[k][0] - mx) / r, (pts[k][1] - my) / r]);
        }
        return out;
    }

    // ------------------------------------------------------------------ bezier / matrix maths

    function segPts(c, k) {
        var k2 = (k + 1) % c.v.length;
        return [c.v[k], add(c.v[k], c.o[k]), add(c.v[k2], c.i[k2]), c.v[k2]];
    }

    function bezPt(P, u) {
        var mt = 1 - u, a = mt * mt * mt, b = 3 * mt * mt * u, c = 3 * mt * u * u, d = u * u * u;
        return [a * P[0][0] + b * P[1][0] + c * P[2][0] + d * P[3][0],
                a * P[0][1] + b * P[1][1] + c * P[2][1] + d * P[3][1]];
    }

    function splitBez(P, u) {
        var p01 = lerp(P[0], P[1], u), p12 = lerp(P[1], P[2], u), p23 = lerp(P[2], P[3], u),
            p012 = lerp(p01, p12, u), p123 = lerp(p12, p23, u), p = lerp(p012, p123, u);
        return [[P[0], p01, p012, p], [p, p123, p23, P[3]]];
    }

    function lerp(p, q, u) { return [p[0] + (q[0] - p[0]) * u, p[1] + (q[1] - p[1]) * u]; }
    function add(p, q) { return [p[0] + q[0], p[1] + q[1]]; }
    function sub(p, q) { return [p[0] - q[0], p[1] - q[1]]; }

    // Affine 2D matrix [a, b, c, d, e, f]: x' = a*x + c*y + e, y' = b*x + d*y + f.
    function mIdent() { return [1, 0, 0, 1, 0, 0]; }

    function mMul(m, n) { // m after n
        return [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
                m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
                m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
    }

    function mInv(m) {
        var det = m[0] * m[3] - m[2] * m[1], a, b, c, d;
        if (Math.abs(det) < 1e-12) {
            throw new Error("A layer or shape group has a scale of 0%. Fix the scale and try again.");
        }
        a = m[3] / det; b = -m[1] / det; c = -m[2] / det; d = m[0] / det;
        return [a, b, c, d, -(a * m[4] + c * m[5]), -(b * m[4] + d * m[5])];
    }

    // AE transform: position * rotation * scale * (-anchor).
    function mTRS(anchor, pos, scale, rotDeg) {
        var r = rotDeg * Math.PI / 180, cs = Math.cos(r), sn = Math.sin(r), sx = scale[0] / 100, sy = scale[1] / 100,
            a = cs * sx, b = sn * sx, c = -sn * sy, d = cs * sy;
        return [a, b, c, d, pos[0] - (a * anchor[0] + c * anchor[1]), pos[1] - (b * anchor[0] + d * anchor[1])];
    }

    function mApply(m, p) { return [m[0] * p[0] + m[2] * p[1] + m[4], m[1] * p[0] + m[3] * p[1] + m[5]]; }
    function mApplyVec(m, v) { return [m[0] * v[0] + m[2] * v[1], m[1] * v[0] + m[3] * v[1]]; }
})($.global.MT);
