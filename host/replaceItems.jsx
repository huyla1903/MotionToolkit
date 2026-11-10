/*
@title        Replace Items (host)
@author       La Gia Huy
@since        2026-09-25
@updated      2026-09-25
@about        Replaces selected duplicate comps/items with a chosen original item.
              Ported from ReplaceItems_v0.5.5.jsx. The original is remembered by item id,
              so it stays valid between panel clicks.
*/

(function (MT) {
    var U = MT.util;
    var R = MT.replaceItems = {};

    var originalId = null;

    function getProjectSelection() {
        if (!app.project || !app.project.selection || app.project.selection.length === 0) {
            return [];
        }

        return app.project.selection;
    }

    function isReplaceableItem(item) {
        return item && !(item instanceof FolderItem) && item.usedIn !== undefined;
    }

    function findItemById(id) {
        if (!app.project || id === null) {
            return null;
        }

        for (var i = 1; i <= app.project.numItems; i++) {
            if (app.project.item(i).id === id) {
                return app.project.item(i);
            }
        }

        return null;
    }

    function replaceItemUses(duplicateItem, replacementItem) {
        var replacementCount = 0;
        var usedIn = duplicateItem.usedIn;

        for (var compIndex = usedIn.length - 1; compIndex >= 0; compIndex--) {
            var comp = usedIn[compIndex];
            if (!(comp instanceof CompItem)) {
                continue;
            }

            for (var layerIndex = comp.numLayers; layerIndex >= 1; layerIndex--) {
                var layer = comp.layer(layerIndex);
                try {
                    if (layer.source === duplicateItem) {
                        layer.replaceSource(replacementItem, true);
                        replacementCount++;
                    }
                } catch (e) {
                }
            }
        }

        return replacementCount;
    }

    R.setOriginal = function () {
        var selection = getProjectSelection();
        var item = selection.length > 0 ? selection[0] : null;

        if (!isReplaceableItem(item)) {
            originalId = null;
            return U.fail("Select a comp or footage item in the Project panel as the original.");
        }

        originalId = item.id;
        return U.ok("Original set to: " + item.name, { name: item.name });
    };

    R.replaceDuplicates = function () {
        var originalItem = findItemById(originalId);
        var selection = getProjectSelection();

        if (!originalItem) {
            originalId = null;
            return U.fail("Set an original item first.");
        }
        if (selection.length === 0) {
            return U.fail("Select the duplicate items to replace in the Project panel.");
        }

        var replaced = 0;
        var removed = 0;
        var skipped = 0;
        var notRemoved = 0;

        app.beginUndoGroup("Replace Duplicates");
        for (var i = selection.length - 1; i >= 0; i--) {
            var item = selection[i];

            if (!isReplaceableItem(item) || item === originalItem) {
                skipped++;
                continue;
            }

            replaced += replaceItemUses(item, originalItem);

            if (item.usedIn.length === 0) {
                try {
                    item.remove();
                    removed++;
                } catch (removeErr) {
                    notRemoved++;
                }
            } else {
                notRemoved++;
            }
        }
        app.endUndoGroup();

        var msg = "Finished!\n" +
            "Layer sources replaced: " + replaced + "\n" +
            "Items removed: " + removed;

        if (notRemoved > 0) {
            msg += "\nItems not removed: " + notRemoved;
        }
        if (skipped > 0) {
            msg += "\nItems skipped: " + skipped;
        }

        return notRemoved > 0 ? U.warn(msg) : U.ok(msg);
    };
})($.global.MT);
