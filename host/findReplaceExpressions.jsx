/*
@title        Find and Replace in Expressions (host)
@author       La Gia Huy
@since        2026-10-30
@updated      2026-10-30
@about        Finds, replaces, or removes expressions across comps, layers, or selected properties.
              Ported from Find and Replace in Expressions_v0.2.2.jsx.
*/

(function (MT) {
    var U = MT.util;
    var F = MT.findReplaceExpressions = {};

    var SCOPE_LABELS = {
        all: "All Comps",
        active: "Active Comp",
        layers: "Selected Layers",
        properties: "Selected Properties"
    };

    function replaceAllLiteral(sourceText, searchText, replacementText) {
        return String(sourceText).split(searchText).join(replacementText);
    }

    // Reading the value evaluates the expression, so expressionError is current even for
    // comps that have not been viewed. Errors that only happen at other times are not caught.
    function hasExpressionError(prop) {
        try {
            prop.value;
        } catch (e) {
        }

        return prop.expressionError !== "";
    }

    // options: { findText, replaceText, removeMode, errorsOnly }
    function processProperty(prop, options) {
        try {
            if (!prop || prop.propertyType !== PropertyType.PROPERTY || !prop.canSetExpression) {
                return 0;
            }
            if (prop.expression === "") {
                return 0;
            }

            // AE may disable an expression when it errors, so the enabled check is skipped here.
            if (options.errorsOnly) {
                if (!hasExpressionError(prop)) {
                    return 0;
                }
                prop.expression = "";
                return 1;
            }

            if (!prop.expressionEnabled) {
                return 0;
            }

            if (options.removeMode) {
                prop.expression = "";
                return 1;
            }

            var oldExpression = prop.expression;
            var newExpression = replaceAllLiteral(oldExpression, options.findText, options.replaceText);
            if (newExpression !== oldExpression) {
                prop.expression = newExpression;
                return 1;
            }
        } catch (e) {
            $.writeln("Error in property '" + prop.name + "': " + e.toString());
        }

        return 0;
    }

    function searchProperties(item, selectedOnly, options) {
        var changedCount = 0;

        if (!item || !item.numProperties) {
            return 0;
        }

        for (var i = 1; i <= item.numProperties; i++) {
            try {
                var prop = item.property(i);
                if (!prop) {
                    continue;
                }

                if (!selectedOnly || prop.selected) {
                    changedCount += processProperty(prop, options);
                }

                if (
                    prop.propertyType === PropertyType.INDEXED_GROUP ||
                    prop.propertyType === PropertyType.NAMED_GROUP
                ) {
                    changedCount += searchProperties(prop, selectedOnly, options);
                }
            } catch (e) {
                $.writeln("Error accessing property " + i + ": " + e.toString());
            }
        }

        return changedCount;
    }

    function processComp(comp, selectedLayersOnly, selectedPropertiesOnly, options) {
        var changedCount = 0;
        var i;

        if (selectedLayersOnly || selectedPropertiesOnly) {
            var layers = comp.selectedLayers;
            for (i = 0; i < layers.length; i++) {
                changedCount += searchProperties(layers[i], selectedPropertiesOnly, options);
            }
        } else {
            for (i = 1; i <= comp.numLayers; i++) {
                changedCount += searchProperties(comp.layer(i), false, options);
            }
        }

        return changedCount;
    }

    // scope: "all" | "active" | "layers" | "properties"
    // errorsOnly (with removeMode): removes only expressions that currently have an error.
    F.run = function (scope, findText, replaceText, removeMode, errorsOnly) {
        var options = {
            findText: String(findText),
            replaceText: String(replaceText),
            removeMode: removeMode === true,
            errorsOnly: removeMode === true && errorsOnly === true
        };
        var actionName = options.errorsOnly ? "Remove Broken Expressions"
            : options.removeMode ? "Remove Expressions" : "Find and Replace Expressions";
        var changedCount = 0;
        var comp;
        var i;

        if (!SCOPE_LABELS[scope]) {
            return U.fail("Unknown scope: " + scope);
        }
        if (!options.removeMode && options.findText === "") {
            return U.fail("Text needs to be entered in the find field.");
        }
        if (!app.project) {
            return U.fail(U.MSG_NO_PROJECT);
        }

        if (scope === "all") {
            var comps = [];
            for (i = 1; i <= app.project.numItems; i++) {
                if (app.project.item(i) instanceof CompItem) {
                    comps[comps.length] = app.project.item(i);
                }
            }
            if (comps.length === 0) {
                return U.fail("No compositions found in the project.");
            }

            app.beginUndoGroup(actionName + " in " + SCOPE_LABELS[scope]);
            for (i = 0; i < comps.length; i++) {
                changedCount += processComp(comps[i], false, false, options);
            }
            app.endUndoGroup();
        } else {
            comp = U.getActiveComp();
            if (!comp) {
                return U.fail(U.MSG_NO_COMP);
            }
            if (scope !== "active" && comp.selectedLayers.length === 0) {
                return U.fail(scope === "layers" ? "No layers selected." : "No selected properties.");
            }

            app.beginUndoGroup(actionName + " in " + SCOPE_LABELS[scope]);
            changedCount = processComp(comp, scope === "layers", scope === "properties", options);
            app.endUndoGroup();
        }

        if (options.errorsOnly) {
            return U.ok("Finished.\nExpressions with errors removed: " + changedCount);
        }

        return U.ok(options.removeMode
            ? "Finished.\nExpressions removed: " + changedCount
            : "Finished.\nExpressions changed: " + changedCount);
    };
})($.global.MT);
