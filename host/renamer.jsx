/*
@title        Find and Replace Item Names (host)
@author       La Gia Huy
@since        2026-09-25
@updated      2026-12-16
@about        Batch renames selected comps and footage items in the Project panel.
              Ported from Find and Replace Item Names_v0.1.1.jsx.
              Rules: line N of the find text pairs with line N of the replace text.
              * and ? in the find text act as wildcards.
              An optional prefix and suffix are added after the rules (not trimmed,
              so spaces and underscores are kept).
*/

(function (MT) {
    var U = MT.util;
    var N = MT.renamer = {};

    var PREVIEW_LIMIT = 50;

    function trimString(value) {
        return String(value).replace(/^\s+|\s+$/g, "");
    }

    function hasText(value) {
        return trimString(value) !== "";
    }

    function collectSelectedItems() {
        var items = [];

        for (var i = 1; i <= app.project.numItems; i++) {
            var item = app.project.item(i);
            if (item.selected && (item instanceof CompItem || item instanceof FootageItem)) {
                items[items.length] = item;
            }
        }

        return items;
    }

    function escapeRegex(text) {
        return String(text).replace(/([\\^$.*+?()[\]{}|])/g, "\\$1");
    }

    function replaceLiteralAll(source, findText, replaceText, matchCase) {
        var src = String(source);
        var find = String(findText);
        var replacement = replaceText === undefined ? "" : String(replaceText);
        var output = "";
        var index = 0;

        if (find === "") {
            return src;
        }

        var compareSource = matchCase ? src : src.toLowerCase();
        var compareFind = matchCase ? find : find.toLowerCase();

        while (index < src.length) {
            if (compareSource.substr(index, find.length) === compareFind) {
                output += replacement;
                index += find.length;
            } else {
                output += src.charAt(index);
                index++;
            }
        }

        return output;
    }

    function wildcardToRegex(pattern, matchCase) {
        var src = String(pattern);
        var regexText = "";

        for (var i = 0; i < src.length; i++) {
            var ch = src.charAt(i);
            if (ch === "*") {
                regexText += "(.*)";
            } else if (ch === "?") {
                regexText += "(.)";
            } else {
                regexText += escapeRegex(ch);
            }
        }

        // Match anywhere in the name (all occurrences), like literal rules.
        // A pattern of only "*" is anchored so it replaces the whole name once
        // instead of also matching the empty string at the end.
        if (/^\**$/.test(src)) {
            return new RegExp("^" + regexText + "$", matchCase ? "" : "i");
        }

        return new RegExp(regexText, matchCase ? "g" : "gi");
    }

    function splitLines(text) {
        return String(text).split(/\r\n|\r|\n/);
    }

    // Line N of the find text pairs with line N of the replace text.
    function parseRules(findBoxText, replaceBoxText, matchCase) {
        var findLines = splitLines(findBoxText);
        var replaceLines = splitLines(replaceBoxText);
        var lineCount = Math.max(findLines.length, replaceLines.length);
        var rules = [];
        var errors = [];

        for (var i = 0; i < lineCount; i++) {
            var findText = i < findLines.length ? trimString(findLines[i]) : "";
            var replaceText = i < replaceLines.length ? trimString(replaceLines[i]) : "";

            if (!hasText(findText)) {
                if (hasText(replaceText)) {
                    errors[errors.length] = "Line " + (i + 1) + " has replace text but no find text.";
                }
                continue;
            }

            var isWildcard = /[\*\?]/.test(findText);

            rules[rules.length] = {
                findText: findText,
                replaceText: replaceText,
                isWildcard: isWildcard,
                matcher: isWildcard ? wildcardToRegex(findText, matchCase) : null
            };
        }

        return { rules: rules, errors: errors };
    }

    function applyRulesToName(name, rules, matchCase, prefix, suffix) {
        var currentName = String(name);

        for (var i = 0; i < rules.length; i++) {
            var rule = rules[i];
            if (rule.isWildcard) {
                currentName = currentName.replace(rule.matcher, rule.replaceText);
            } else {
                currentName = replaceLiteralAll(currentName, rule.findText, rule.replaceText, matchCase);
            }
        }

        return prefix + currentName + suffix;
    }

    function optionalText(value) {
        return value === undefined || value === null ? "" : String(value);
    }

    // Shared validation for preview and rename. Returns { items, rules, prefix, suffix } or { error }.
    function prepare(findBoxText, replaceBoxText, matchCase, prefix, suffix) {
        if (!app.project) {
            return { error: U.MSG_NO_PROJECT };
        }

        var items = collectSelectedItems();
        if (items.length === 0) {
            return { error: "Select one or more comps or footage items in the Project panel first." };
        }

        var parsed = parseRules(findBoxText, replaceBoxText, matchCase);
        if (parsed.errors.length > 0) {
            return { error: "Fix the Find / Replace lines first:\n" + parsed.errors.join("\n") };
        }
        prefix = optionalText(prefix);
        suffix = optionalText(suffix);
        if (parsed.rules.length === 0 && prefix === "" && suffix === "") {
            return { error: "Enter at least one rename rule, a prefix or a suffix." };
        }

        return { items: items, rules: parsed.rules, prefix: prefix, suffix: suffix };
    }

    N.preview = function (findBoxText, replaceBoxText, matchCase, prefix, suffix) {
        var prep = prepare(findBoxText, replaceBoxText, matchCase, prefix, suffix);
        if (prep.error) {
            return U.fail(prep.error);
        }

        var lines = [];
        var changed = 0;
        for (var i = 0; i < prep.items.length; i++) {
            var oldName = String(prep.items[i].name);
            var newName = applyRulesToName(oldName, prep.rules, matchCase, prep.prefix, prep.suffix);
            if (newName !== oldName) {
                changed++;
            }
            if (i < PREVIEW_LIMIT) {
                lines[lines.length] = (newName === oldName ? "  " : "* ") + oldName + "  ->  " + newName;
            }
        }
        if (prep.items.length > PREVIEW_LIMIT) {
            lines[lines.length] = "... (" + (prep.items.length - PREVIEW_LIMIT) + " more)";
        }

        return U.ok(changed + " of " + prep.items.length + " selected item(s) will be renamed.", {
            lines: lines
        });
    };

    N.rename = function (findBoxText, replaceBoxText, matchCase, prefix, suffix) {
        var prep = prepare(findBoxText, replaceBoxText, matchCase, prefix, suffix);
        if (prep.error) {
            return U.fail(prep.error);
        }

        var renamedCount = 0;
        var errors = [];

        app.beginUndoGroup("Batch Rename Project Items");
        for (var i = 0; i < prep.items.length; i++) {
            var item = prep.items[i];
            var oldName = String(item.name);
            var newName = applyRulesToName(oldName, prep.rules, matchCase, prep.prefix, prep.suffix);

            if (!hasText(newName)) {
                errors[errors.length] = oldName + ": result would be blank.";
                continue;
            }

            if (newName !== oldName) {
                try {
                    item.name = newName;
                    renamedCount++;
                } catch (renameErr) {
                    errors[errors.length] = oldName + ": " + renameErr.toString();
                }
            }
        }
        app.endUndoGroup();

        var message = "Renamed " + renamedCount + " item(s).";
        if (errors.length > 0) {
            return U.warn(message + "\nSome items could not be renamed:\n" + errors.join("\n"));
        }

        return U.ok(message);
    };
})($.global.MT);
