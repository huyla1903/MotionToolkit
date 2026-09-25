/*
@title        OCD (host)
@about        Reduces and organizes an After Effects project into standard folders.
              Ported from OCD_v3.2.jsx. The Yes/No confirm is replaced by the `reduce` argument.
*/

(function (MT) {
    var U = MT.util;
    var O = MT.ocd = {};

    var FOLDER_RENDER_COMP = "01 Render Comp";
    var FOLDER_PRECOMP = "02 Pre-comp";
    var FOLDER_FOOTAGE = "Footage";
    var FOLDER_SOLID = "Solid";
    var FOLDER_PLACEHOLDER = "Placeholder";
    var FOLDER_TEMP = "tmp";

    O.run = function (reduce) {
        if (!app.project) {
            return U.fail(U.MSG_NO_PROJECT);
        }

        var selectedItems = getSelectedItems();
        if (reduce && selectedItems.length === 0) {
            return U.fail("Please select at least one item to reduce the project.");
        }

        app.beginUndoGroup("OCD");
        try {
            if (reduce) {
                reduceProjectToSelectedItems(selectedItems);
            }

            app.project.consolidateFootage();
            app.project.removeUnusedFootage();
            organizeProject();
        } finally {
            app.endUndoGroup();
        }

        return U.ok(reduce ? "Project reduced and organized." : "Project organized.");
    };

    function reduceProjectToSelectedItems(selectedItems) {
        var keepItems = collectDependencies(selectedItems);

        for (var i = app.project.numItems; i >= 1; i--) {
            var item = app.project.item(i);
            if (!U.isInArray(item, keepItems)) {
                try {
                    item.remove();
                } catch (removeErr) {
                }
            }
        }
    }

    function organizeProject() {
        var renderCompFolder = app.project.items.addFolder(FOLDER_RENDER_COMP);
        var precompFolder = app.project.items.addFolder(FOLDER_PRECOMP);
        var footageFolder = app.project.items.addFolder(FOLDER_FOOTAGE);
        var solidFolder = app.project.items.addFolder(FOLDER_SOLID);
        var tempFolder = app.project.items.addFolder(FOLDER_TEMP);

        var comps = getProjectItemsByKind("comp");
        var precomps = getPrecomps();
        var footage = getProjectItemsByKind("footage");
        var solids = getSolids();
        var placeholders = getPlaceholders();
        var existingFolders = getProjectItemsByKind("folder");

        removeItemFromArray(existingFolders, renderCompFolder);
        removeItemFromArray(existingFolders, precompFolder);
        removeItemFromArray(existingFolders, footageFolder);
        removeItemFromArray(existingFolders, solidFolder);
        removeItemFromArray(existingFolders, tempFolder);

        moveItemsToFolder(existingFolders, tempFolder);
        moveItemsToFolder(comps, renderCompFolder);
        moveItemsToFolder(precomps, precompFolder);
        moveItemsToFolder(footage, footageFolder);
        moveItemsToFolder(solids, solidFolder);

        createExtensionFolders(footageFolder);

        if (placeholders.length > 0) {
            var placeholderFolder = app.project.items.addFolder(FOLDER_PLACEHOLDER);
            placeholderFolder.parentFolder = footageFolder;
            moveItemsToFolder(placeholders, placeholderFolder);
        }

        try {
            tempFolder.remove();
        } catch (e) {
        }
    }

    function getProjectItemsByKind(kind) {
        var result = [];

        for (var i = 1; i <= app.project.numItems; i++) {
            var item = app.project.item(i);

            if (kind === "comp" && item instanceof CompItem) {
                result[result.length] = item;
            } else if (kind === "folder" && item instanceof FolderItem) {
                result[result.length] = item;
            } else if (kind === "footage" && item instanceof FootageItem) {
                result[result.length] = item;
            }
        }

        return result;
    }

    function getSelectedItems() {
        var selectedItems = [];

        for (var i = 1; i <= app.project.numItems; i++) {
            var item = app.project.item(i);
            if (item.selected) {
                selectedItems[selectedItems.length] = item;
            }
        }

        return selectedItems;
    }

    function getPrecomps() {
        var result = [];

        for (var i = 1; i <= app.project.numItems; i++) {
            var item = app.project.item(i);
            if (item instanceof CompItem && item.usedIn && item.usedIn.length > 0) {
                result[result.length] = item;
            }
        }

        return result;
    }

    function getSolids() {
        var result = [];

        for (var i = 1; i <= app.project.numItems; i++) {
            var item = app.project.item(i);
            if (isSolid(item)) {
                result[result.length] = item;
            }
        }

        return result;
    }

    function getPlaceholders() {
        var result = [];

        for (var i = 1; i <= app.project.numItems; i++) {
            var item = app.project.item(i);
            if (item instanceof FootageItem && item.name === FOLDER_PLACEHOLDER) {
                result[result.length] = item;
            }
        }

        return result;
    }

    function createExtensionFolders(parentFolder) {
        var extensions = getAllFootageExtensions();

        for (var i = 0; i < extensions.length; i++) {
            var extensionFolder = app.project.items.addFolder(extensions[i]);
            var items = getFootageByExtension(extensions[i]);

            moveItemsToFolder(items, extensionFolder);
            extensionFolder.parentFolder = parentFolder;
        }
    }

    function getAllFootageExtensions() {
        var extensions = [];

        for (var i = 1; i <= app.project.numItems; i++) {
            var item = app.project.item(i);
            if (item instanceof FootageItem && !isSolid(item)) {
                var extension = getFileExtension(item.name);
                if (extension && !U.isInArray(extension, extensions)) {
                    extensions[extensions.length] = extension;
                }
            }
        }

        extensions.sort();
        return extensions;
    }

    function getFootageByExtension(extension) {
        var result = [];

        for (var i = 1; i <= app.project.numItems; i++) {
            var item = app.project.item(i);
            if (item instanceof FootageItem && !isSolid(item) && getFileExtension(item.name) === extension) {
                result[result.length] = item;
            }
        }

        return result;
    }

    function getFileExtension(itemName) {
        var parts = String(itemName).split(".");
        if (parts.length < 2) {
            return null;
        }

        return parts[parts.length - 1].toLowerCase();
    }

    function isSolid(item) {
        try {
            return !!(item instanceof FootageItem && item.mainSource && item.mainSource.color);
        } catch (e) {
            return false;
        }
    }

    function moveItemsToFolder(items, parentFolder) {
        if (!items) {
            return;
        }

        for (var i = 0; i < items.length; i++) {
            try {
                if (items[i] && items[i] !== parentFolder) {
                    items[i].parentFolder = parentFolder;
                }
            } catch (e) {
            }
        }
    }

    function collectDependencies(items) {
        var dependencies = [];

        for (var i = 0; i < items.length; i++) {
            collectItemAndDependencies(items[i], dependencies);
        }

        return dependencies;
    }

    function collectItemAndDependencies(item, dependencies) {
        if (!isValidProjectItem(item) || U.isInArray(item, dependencies)) {
            return;
        }

        dependencies[dependencies.length] = item;

        if (item.parentFolder && item.parentFolder !== app.project.rootFolder) {
            collectParentFolders(item.parentFolder, dependencies);
        }

        if (item instanceof FolderItem) {
            collectFolderContents(item, dependencies);
        } else if (item instanceof CompItem) {
            collectCompLayerSources(item, dependencies);
        }
    }

    function collectParentFolders(folder, dependencies) {
        while (folder && folder !== app.project.rootFolder) {
            if (!U.isInArray(folder, dependencies)) {
                dependencies[dependencies.length] = folder;
            }
            folder = folder.parentFolder;
        }
    }

    function collectFolderContents(folder, dependencies) {
        for (var i = 1; i <= app.project.numItems; i++) {
            var item = app.project.item(i);
            if (item.parentFolder === folder) {
                collectItemAndDependencies(item, dependencies);
            }
        }
    }

    function collectCompLayerSources(comp, dependencies) {
        for (var i = 1; i <= comp.numLayers; i++) {
            try {
                var layer = comp.layer(i);
                if (layer && layer.source) {
                    collectItemAndDependencies(layer.source, dependencies);
                }
            } catch (e) {
            }
        }
    }

    function isValidProjectItem(item) {
        try {
            return item && item.id !== undefined && item.parentFolder !== undefined;
        } catch (e) {
            return false;
        }
    }

    function removeItemFromArray(items, itemToRemove) {
        for (var i = items.length - 1; i >= 0; i--) {
            if (items[i] === itemToRemove) {
                items.splice(i, 1);
            }
        }
    }
})($.global.MT);
