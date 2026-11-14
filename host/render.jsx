/*
@title        Render (host)
@author       La Gia Huy
@since        2026-11-13
@updated      2026-11-13
@about        Adds comps to the render queue, or sends them to Adobe Media Encoder (AE 2017+):
              - which comps: selected in the Project panel, all, or names matching keywords (any/every)
              - optionally clears the render queue first
              - output folder (empty = the project's folder) and output module template
              - file name from the comp name, the comp comment (falls back to the name) or a CSV
                size map, with an optional prefix and a none / timestamp / custom suffix
              CSV headers: Display name, PX Wide, PX High or PX Height, PIXEL MAP (optional).
              CSV names: DisplayName_WxH, or DisplayName_<pixel map> for comps named "WxH_in_WxH".
              Merges AddCompsToRenderQueue_v0.6.0.jsx and AddCompsToRenderQueue_withCSV_v0.6.0.jsx.
*/

(function (MT) {
    var U = MT.util;
    var R = MT.render = {};

    var FILENAME_UNSAFE_CHARS = /[\\\/:\*\?"<>\|\u0000-\u001F]/g;
    var WHITESPACE_ONLY = /^\s*$/;

    // ---------------------------------------------------------------- helpers

    function trim(value) {
        return String(value === undefined || value === null ? "" : value).replace(/^\s+|\s+$/g, "");
    }

    function sanitizeFilename(s) {
        var sanitized = String(s).replace(FILENAME_UNSAFE_CHARS, "_").replace(/\s+$/, "");
        return sanitized || "Untitled";
    }

    function normalizePrefix(value) {
        var prefix = trim(value).replace(FILENAME_UNSAFE_CHARS, "_");
        if (prefix.length > 0 && !/[ _-]$/.test(prefix)) {
            prefix += "_";
        }
        return prefix;
    }

    function yymmddhhmm(d) {
        function pad(n) {
            return (n < 10 ? "0" : "") + n;
        }
        return String(d.getFullYear()).slice(-2) + pad(d.getMonth() + 1) + pad(d.getDate()) +
            pad(d.getHours()) + pad(d.getMinutes());
    }

    function getComps(filter) {
        var out = [];
        var item;
        for (var i = 1; i <= app.project.numItems; i++) {
            item = app.project.item(i);
            if (item instanceof CompItem && (!filter || filter(item))) {
                out[out.length] = item;
            }
        }
        return out;
    }

    function parseKeywords(text) {
        var out = [];
        var parts = String(text || "").split(/[\r\n,]+/);
        var keyword;
        for (var i = 0; i < parts.length; i++) {
            keyword = trim(parts[i]);
            if (keyword !== "" && !U.isInArray(keyword, out)) {
                out[out.length] = keyword;
            }
        }
        return out;
    }

    function nameMatches(name, keywords, matchAll) {
        var lowerName = String(name).toLowerCase();
        var hit;
        for (var i = 0; i < keywords.length; i++) {
            hit = lowerName.indexOf(String(keywords[i]).toLowerCase()) !== -1;
            if (matchAll && !hit) {
                return false;
            }
            if (!matchAll && hit) {
                return true;
            }
        }
        return matchAll;
    }

    function getUnmatchedKeywords(keywords, comps) {
        var out = [];
        var found, j;
        for (var i = 0; i < keywords.length; i++) {
            found = false;
            for (j = 0; j < comps.length; j++) {
                if (nameMatches(comps[j].name, [keywords[i]], true)) {
                    found = true;
                    break;
                }
            }
            if (!found) {
                out[out.length] = keywords[i];
            }
        }
        return out;
    }

    // ---------------------------------------------------------------- CSV size map

    function parseCSVLine(line, delimiter) {
        var result = [];
        var current = "";
        var inQuotes = false;
        var ch;

        for (var i = 0; i < line.length; i++) {
            ch = line.charAt(i);
            if (ch === '"') {
                if (inQuotes && i + 1 < line.length && line.charAt(i + 1) === '"') {
                    current += '"';
                    i++;
                } else {
                    inQuotes = !inQuotes;
                }
            } else if (ch === delimiter && !inQuotes) {
                result[result.length] = current;
                current = "";
            } else {
                current += ch;
            }
        }

        result[result.length] = current;
        return result;
    }

    function normalizeHeader(value) {
        var text = String(value || "");
        if (text.charCodeAt(0) === 0xFEFF) {
            text = text.substr(1);
        }
        return trim(text.toLowerCase().replace(/\s+/g, " "));
    }

    function headerIndexLookup(headerRow) {
        var nameIdx = -1;
        var widthIdx = -1;
        var heightIdx = -1;
        var pixelMapIdx = -1;
        var h;

        for (var i = 0; i < headerRow.length; i++) {
            h = normalizeHeader(headerRow[i]);
            if (nameIdx === -1 && (h === "display name" || h === "displayname" || h === "name display")) {
                nameIdx = i;
            } else if (widthIdx === -1 && (h === "px wide" || h === "pxwide" || h === "px width" || h === "width")) {
                widthIdx = i;
            } else if (heightIdx === -1 && (h === "px height" || h === "pxheight" || h === "height" ||
                    h === "px high" || h === "pxhigh" || h === "px heigh" || h === "heigh")) {
                heightIdx = i;
            } else if (pixelMapIdx === -1 && (h === "pixel map" || h === "pixelmap")) {
                pixelMapIdx = i;
            }
        }

        if (nameIdx < 0 || widthIdx < 0 || heightIdx < 0) {
            return null;
        }
        return { name: nameIdx, width: widthIdx, height: heightIdx, pixelMap: pixelMapIdx };
    }

    function getCell(values, index) {
        return index >= 0 && index < values.length ? values[index] : "";
    }

    function toIntSafe(value) {
        var number = parseInt(value, 10);
        return isNaN(number) ? null : number;
    }

    // Returns { map } on success or { error } with a message saying what to fix.
    function buildMapFromCSV(file) {
        var text, lines, delimiter, header, idx, map, cols, width, height, displayName, key, i;

        file.encoding = "UTF-8";
        if (!file.open("r")) {
            return { error: "Could not open the CSV file " + file.fsName + ". Close it in other apps and try again." };
        }
        text = file.read();
        file.close();

        lines = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
        while (lines.length > 0 && WHITESPACE_ONLY.test(lines[lines.length - 1])) {
            lines.pop();
        }
        if (lines.length < 2) {
            return { error: "The CSV has no data rows. It needs a header row and at least one size row." };
        }

        delimiter = (lines[0].match(/;/g) || []).length > (lines[0].match(/,/g) || []).length ? ";" : ",";
        header = parseCSVLine(lines[0], delimiter);
        idx = headerIndexLookup(header);
        if (!idx) {
            return { error: "The CSV is missing required headers (Display name, PX Wide, PX High or PX Height). " +
                "Found: " + header.join(", ") };
        }

        map = { count: 0, rows: {} };
        for (i = 1; i < lines.length; i++) {
            if (WHITESPACE_ONLY.test(lines[i])) {
                continue;
            }
            cols = parseCSVLine(lines[i], delimiter);
            width = toIntSafe(getCell(cols, idx.width));
            height = toIntSafe(getCell(cols, idx.height));
            displayName = trim(getCell(cols, idx.name));
            if (!width || !height || !displayName) {
                continue;
            }
            key = width + "x" + height;
            if (!map.rows.hasOwnProperty(key)) {
                map.rows[key] = { displayName: displayName, pixelMap: trim(getCell(cols, idx.pixelMap)) };
                map.count++;
            }
        }

        if (map.count === 0) {
            return { error: "No usable rows in the CSV. Each row needs a Display name and whole-number PX Wide and PX High values." };
        }
        return { map: map };
    }

    function cleanDisplayName(value) {
        var text = String(value);
        text = text.replace(/(?:^|[ _\-])\d+\s*[xX]\s*\d+(?=$|[ _\-])/g, "");
        text = text.replace(/\bin\s*\d+\s*[xX]\s*\d+/gi, "");
        text = text.replace(/[ _\-]{2,}/g, " ");
        text = text.replace(/^[ _\-]+|[ _\-]+$/g, "");
        return text || "Untitled";
    }

    function pixelMapNeedsDefault(pixelMap) {
        if (!pixelMap || /^\s*(pixel\s*map)\s*$/i.test(pixelMap)) {
            return true;
        }
        return !/\d+\s*[xX]\s*\d+/.test(pixelMap);
    }

    function csvNameForComp(comp, csvMap) {
        var m = /(\d+)\s*[xX]\s*(\d+)\s*_in_\s*(\d+)\s*[xX]\s*(\d+)/.exec(String(comp.name));
        var key, row, pixelMap;

        if (m) {
            key = parseInt(m[1], 10) + "x" + parseInt(m[2], 10);
            row = csvMap.rows[key] || null;
            pixelMap = row && row.pixelMap ? String(row.pixelMap) : "";
            if (pixelMapNeedsDefault(pixelMap)) {
                pixelMap = key + "_in_" + parseInt(m[3], 10) + "x" + parseInt(m[4], 10) + " pixel map";
            }
            return cleanDisplayName(row && row.displayName ? row.displayName : comp.name) + "_" +
                trim(pixelMap.replace(/\s+/g, " "));
        }

        key = comp.width + "x" + comp.height;
        row = csvMap.rows[key] || null;
        return cleanDisplayName(row && row.displayName ? row.displayName : comp.name) + "_" + key;
    }

    // ---------------------------------------------------------------- render queue

    // Items that are rendering cannot be removed; they are left in place.
    function clearRenderQueue(rq) {
        for (var j = rq.numItems; j >= 1; j--) {
            try {
                rq.item(j).remove();
            } catch (e) {
            }
        }
    }

    // queueInAME sends every queued item, so other queued items are unchecked while sending and
    // checked again afterwards. The added items are removed once they are in Media Encoder.
    // Returns an error message, or "" on success.
    function sendToMediaEncoder(rq, items) {
        var paused = [];
        var other, j;

        try {
            for (j = 1; j <= rq.numItems; j++) {
                other = rq.item(j);
                if (other.status === RQItemStatus.QUEUED && !U.isInArray(other, items)) {
                    other.render = false;
                    paused[paused.length] = other;
                }
            }

            if (!rq.canQueueInAME) {
                return "The comps could not be sent to Media Encoder. Check that Adobe Media Encoder is " +
                    "installed; the comps were left in the render queue.";
            }

            rq.queueInAME(false);

            for (j = items.length - 1; j >= 0; j--) {
                try {
                    items[j].remove();
                } catch (removeErr) {
                }
            }
            return "";
        } catch (e) {
            return "Error sending comps to Media Encoder: " + e.toString() + ". The comps were left in the render queue.";
        } finally {
            for (j = 0; j < paused.length; j++) {
                try {
                    paused[j].render = true;
                } catch (restoreErr) {
                }
            }
        }
    }

    // ---------------------------------------------------------------- panel commands

    // Output module template names (hidden ones left out). When the queue is empty, a temporary
    // item is added for the first comp and removed again.
    R.listTemplates = function () {
        var rq, rqItem, isTemp, names, out, comps, j;

        if (!app.project) {
            return U.fail(U.MSG_NO_PROJECT);
        }

        rq = app.project.renderQueue;
        rqItem = null;
        isTemp = false;
        out = [];
        try {
            if (rq.numItems > 0) {
                rqItem = rq.item(1);
            } else {
                comps = getComps();
                if (comps.length === 0) {
                    return U.warn("Add a comp to the project to list the output module templates.", { templates: [] });
                }
                rqItem = rq.items.add(comps[0]);
                isTemp = true;
            }

            names = rqItem.outputModule(1).templates;
            for (j = 0; j < names.length; j++) {
                if (names[j].indexOf("_HIDDEN") !== 0) {
                    out[out.length] = names[j];
                }
            }
        } finally {
            if (isTemp && rqItem) {
                try {
                    rqItem.remove();
                } catch (removeErr) {
                }
            }
        }

        return U.ok(out.length + " output module template(s) found.", { templates: out });
    };

    R.chooseFolder = function (current) {
        var start = current && Folder(current).exists ? Folder(current)
            : (app.project && app.project.file ? app.project.file.parent : Folder.myDocuments);
        var folder = start.selectDlg("Choose the output folder");

        if (!folder) {
            return U.ok("Output folder unchanged.", null);
        }
        return U.ok("Output folder set.", { path: folder.fsName });
    };

    R.chooseCsv = function (current) {
        var start = current && File(current).exists ? File(current) : File(Folder.myDocuments.fsName + "/sizes.csv");
        var file = start.openDlg("Choose the CSV size map", "CSV files:*.csv", false);

        if (!file) {
            return U.ok("CSV unchanged.", null);
        }
        return U.ok("CSV size map set.", { path: file.fsName });
    };

    // opts: { source: "selected"|"all"|"keywords", keywords, matchAll, clearQueue, folder,
    //         template ("" = default), nameMode: "name"|"comment"|"csv", csvPath, prefix,
    //         suffixMode: "none"|"timestamp"|"custom", customSuffix, target: "renderQueue"|"mediaEncoder" }
    R.run = function (opts) {
        var rq, comps, keywords, unmatched, folder, csvMap, csvResult, csvFile, prefix, suffix,
            templateFailed, itemErrors, added, lines, comp, rqItem, om, base, ameError, verb, i;

        if (!app.project) {
            return U.fail(U.MSG_NO_PROJECT);
        }
        opts = opts || {};
        rq = app.project.renderQueue;
        unmatched = [];

        if (opts.target === "mediaEncoder" && typeof rq.queueInAME !== "function") {
            return U.fail("Send to Media Encoder needs After Effects CC 2017 or newer. Use Add to render queue instead.");
        }

        // Comps
        if (opts.source === "all") {
            comps = getComps();
            if (comps.length === 0) {
                return U.fail("The project has no compositions.");
            }
        } else if (opts.source === "keywords") {
            keywords = parseKeywords(opts.keywords);
            if (keywords.length === 0) {
                return U.fail("Type at least one keyword, one per line or comma-separated.");
            }
            comps = getComps(function (item) {
                return nameMatches(item.name, keywords, opts.matchAll === true);
            });
            if (comps.length === 0) {
                return U.fail("No comp name contains " + (opts.matchAll ? "every" : "any") +
                    " of these keywords: " + keywords.join(", "));
            }
            if (!opts.matchAll) {
                unmatched = getUnmatchedKeywords(keywords, comps);
            }
        } else {
            comps = getComps(function (item) {
                return item.selected;
            });
            if (comps.length === 0) {
                return U.fail("Select at least one composition in the Project panel.");
            }
        }

        // Output folder
        if (opts.folder && !WHITESPACE_ONLY.test(opts.folder)) {
            folder = new Folder(trim(opts.folder));
            if (!folder.exists) {
                return U.fail("The output folder does not exist: " + opts.folder);
            }
        } else if (app.project.file) {
            folder = app.project.file.parent;
        } else {
            return U.fail("Choose an output folder, or save the project to render next to it.");
        }

        // CSV size map
        csvMap = null;
        if (opts.nameMode === "csv") {
            if (!opts.csvPath || WHITESPACE_ONLY.test(opts.csvPath)) {
                return U.fail("Choose the CSV size map, or pick another File name option.");
            }
            csvFile = new File(trim(opts.csvPath));
            if (!csvFile.exists) {
                return U.fail("The CSV file does not exist: " + opts.csvPath);
            }
            csvResult = buildMapFromCSV(csvFile);
            if (csvResult.error) {
                return U.fail(csvResult.error);
            }
            csvMap = csvResult.map;
        }

        prefix = normalizePrefix(opts.prefix);
        suffix = "";
        if (opts.suffixMode === "timestamp") {
            suffix = "_" + yymmddhhmm(new Date());
        } else if (opts.suffixMode === "custom") {
            suffix = String(opts.customSuffix || "").replace(FILENAME_UNSAFE_CHARS, "");
        }

        templateFailed = [];
        itemErrors = [];
        added = [];

        app.beginUndoGroup("Add Comps to Render Queue");
        if (opts.clearQueue) {
            clearRenderQueue(rq);
        }
        for (i = 0; i < comps.length; i++) {
            comp = comps[i];
            try {
                rqItem = rq.items.add(comp);
                om = rqItem.outputModule(1);

                if (opts.template) {
                    try {
                        om.applyTemplate(opts.template);
                    } catch (templateErr) {
                        templateFailed[templateFailed.length] = comp.name;
                    }
                }

                if (csvMap) {
                    base = csvNameForComp(comp, csvMap);
                } else if (opts.nameMode === "comment" && comp.comment && !WHITESPACE_ONLY.test(comp.comment)) {
                    base = comp.comment;
                } else {
                    base = comp.name;
                }

                om.file = new File(folder.fsName + "/" + prefix + sanitizeFilename(base) + suffix);
                added[added.length] = rqItem;
            } catch (errItem) {
                itemErrors[itemErrors.length] = comp.name + ": " + errItem.toString();
            }
        }
        app.endUndoGroup();

        lines = [];
        if (templateFailed.length > 0) {
            lines[lines.length] = "Template \"" + opts.template + "\" not applied (default output module used) to: " +
                templateFailed.join(", ");
        }
        if (unmatched.length > 0) {
            lines[lines.length] = "Keywords that matched no comp: " + unmatched.join(", ");
        }
        for (i = 0; i < itemErrors.length; i++) {
            lines[lines.length] = "Not added: " + itemErrors[i];
        }

        verb = "Added " + added.length + " comp(s) to the render queue";
        if (opts.target === "mediaEncoder" && added.length > 0) {
            ameError = sendToMediaEncoder(rq, added);
            if (ameError) {
                lines[lines.length] = ameError;
            } else {
                verb = "Sent " + added.length + " comp(s) to Media Encoder";
            }
        }

        if (lines.length > 0) {
            return U.warn(verb + ", with notes (see below).", { lines: lines });
        }
        return U.ok(verb + ", output to " + folder.fsName + ".", { lines: [] });
    };
})($.global.MT);
